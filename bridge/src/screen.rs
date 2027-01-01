//! Pure parsers over a pane's plain text (`pane_read`, no ANSI), used until
//! the operator API has a needs-input state and `agent_transcript`
//! (API_GAPS.txt items 31 and 32).
//!
//! - [`detect_needs_input`]: is the agent waiting for the user? The Claude
//!   Code permission box (`Do you want to …?` with `❯ 1. Yes / 2. … / 3. No`),
//!   a numbered choice, a `(y/n)` prompt, or a trailing question once the
//!   agent is idle.
//! - [`parse_transcript`]: scrollback as [`Item`]s (user prompt, assistant
//!   text, tool calls with their result lines, activity summaries, status
//!   lines), with [`Item::Raw`] for whatever does not parse.
//!
//! Both are heuristics over what a harness draws; they never fail, and an
//! unknown layout degrades to `None` / `Raw`. The samples they are tested
//! on are in `tests/fixtures/screens/`.

use serde::{Deserialize, Serialize};

/// The harness that drew a pane (`AgentSummary.harness` / pane_list
/// `agent.harness`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Harness {
    /// Claude Code.
    Claude,
    /// pi.
    Pi,
    /// Anything else: generic rules only.
    Other,
}

impl Harness {
    /// From a harness name (`claude`, `pi`, ...; case-insensitive).
    pub fn parse(name: &str) -> Harness {
        match name.trim().to_ascii_lowercase().as_str() {
            "claude" | "claude-code" | "claude_code" | "claudecode" => Harness::Claude,
            "pi" => Harness::Pi,
            _ => Harness::Other,
        }
    }
}

/// What kind of input an agent waits for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NeedsInputKind {
    /// A tool permission box (answer with the option's key).
    Permission,
    /// A question: numbered choices, or free text when `options` is empty
    /// (answer with `agent_prompt`).
    Question,
    /// A `(y/n)` prompt (answer with `y` or `n`).
    YesNo,
}

/// One answer: `key` is what to send with `pane_keys` (`"1"`, `"y"`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InputOption {
    pub key: String,
    pub label: String,
    /// The option the cursor is on (`❯`), when the harness shows one.
    #[serde(default)]
    pub selected: bool,
}

/// An agent waiting for the user, parsed from its screen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NeedsInput {
    pub kind: NeedsInputKind,
    /// The box title (`Bash command`, `Edit file`), else the question.
    pub title: String,
    /// The question line (`Do you want to proceed?`).
    pub question: String,
    /// The command or file the permission is for.
    pub command: Option<String>,
    /// The harness's description of why (the line under the command).
    pub reason: Option<String>,
    /// Numbered options, `y`/`n`, or none for a free-text question.
    pub options: Vec<InputOption>,
    /// The box's lines as drawn (borders stripped), for a fallback view.
    pub raw_box: String,
}

/// One block of a parsed transcript.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Item {
    /// A prompt the user (or the board) sent: Claude's `❯ …`.
    User { text: String },
    /// The agent's text.
    Assistant { text: String },
    /// A tool call: Claude's `● Name(target)` with its `⎿` lines, pi's
    /// `$ cmd`, `write path`, `✓ tool {…}`.
    Tool {
        name: String,
        target: Option<String>,
        /// Result lines as drawn.
        output: Vec<String>,
        /// `Read 120 lines`, `Wrote 40 lines`.
        lines: Option<u64>,
        /// `4 additions` / `Added 4 lines`.
        added: Option<u64>,
        /// `2 removals` / `removed 2 lines`.
        removed: Option<u64>,
        /// `Exit code 1`.
        exit_code: Option<i64>,
        /// pi's `✓` / `✗`.
        ok: Option<bool>,
        /// pi's `Took 0.3s`.
        elapsed: Option<String>,
    },
    /// A collapsed summary of tool calls (`Read 1 file, ran 6 shell commands`).
    Activity { text: String },
    /// A status line: the banner's model, Claude's spinner / turn-end line,
    /// pi's `Working` rule and token footer.
    Status {
        text: String,
        model: Option<String>,
        tokens: Option<String>,
        context: Option<String>,
        elapsed: Option<String>,
        /// The agent is mid-turn.
        working: bool,
    },
    /// Lines no rule recognised.
    Raw { text: String },
}

// ---------------------------------------------------------------- lines

const RULE_CHARS: &[char] = &[
    '─', '━', '═', '╭', '╮', '╰', '╯', '┌', '┐', '└', '┘', '├', '┤', '╌', '┄', '▔', '▁',
];
const BORDER_CHARS: &[char] = &['│', '┃', '║'];
const SPINNER_CHARS: &[char] = &['·', '✢', '✳', '✶', '✻', '✽', '*', '∗', '⏺'];
const OPTION_MARKERS: &[char] = &['❯', '>', '→', '›', '▸', '▶'];
const BANNER_CHARS: &[char] = &['▐', '▌', '▛', '▜', '▝', '▘', '▙', '▟', '█', '▀', '▄'];

/// A line without trailing space and without box borders (`│ … │`, nested).
fn strip_borders(line: &str) -> String {
    let mut s = line.trim_end();
    let mut stripped = false;
    loop {
        let t = s.trim_start();
        let Some(first) = t.chars().next() else { break };
        if !BORDER_CHARS.contains(&first) {
            break;
        }
        s = &t[first.len_utf8()..];
        stripped = true;
        let e = s.trim_end();
        if let Some(last) = e.chars().last() {
            if BORDER_CHARS.contains(&last) {
                s = &e[..e.len() - last.len_utf8()];
            }
        }
        s = s.trim_end();
    }
    if stripped { s.trim().to_string() } else { s.trim_end().to_string() }
}

/// A horizontal rule or box edge, also with a label (`── ⠏ Working ──`).
fn is_rule(t: &str) -> bool {
    let t = t.trim();
    if t.is_empty() {
        return false;
    }
    if t.chars().all(|c| RULE_CHARS.contains(&c) || BORDER_CHARS.contains(&c) || c == ' ') {
        return t.chars().any(|c| RULE_CHARS.contains(&c));
    }
    t.starts_with("──") && t.ends_with("──")
}

/// The raw line starts a top-level rule (not one nested in a `│` box).
fn is_top_rule(raw: &str) -> bool {
    let t = raw.trim();
    t.chars().next().is_some_and(|c| RULE_CHARS.contains(&c)) && is_rule(t)
}

/// An empty input prompt (`❯` or `>` alone).
fn is_empty_prompt(t: &str) -> bool {
    matches!(t.trim(), "❯" | ">" | "›")
}

/// pi's token footer: `↑2.5M ↓106k R26M CH99.9% $23.437 (sub) 42.6%/500k (auto)`.
fn is_pi_usage(t: &str) -> bool {
    let t = t.trim();
    t.starts_with('↑') && t.contains('↓')
}

/// A harness footer line: Claude's mode line and hints, pi's token line.
fn is_footer_status(t: &str) -> bool {
    let t = t.trim();
    t.contains("⏵⏵")
        || t.contains("shift+tab to cycle")
        || t.starts_with("? for shortcuts")
        || t.contains("esc to interrupt")
        || t.contains("ctrl+b to run in background")
        || is_pi_usage(t)
}

/// A cwd line in pi's footer (`~/app (main)`).
fn is_cwd_line(t: &str) -> bool {
    let t = t.trim();
    (t.starts_with("~/") || t == "~" || t.starts_with('/'))
        && t.split_whitespace().count() <= 2
}

/// Claude's spinner line while working: `· Reticulating… (1m 43s · ↓ 8.0k tokens)`.
fn is_claude_spinner(t: &str) -> bool {
    let t = t.trim();
    t.chars().next().is_some_and(|c| SPINNER_CHARS.contains(&c))
        && t.contains('…')
        && (t.contains('(') || t.contains("esc to interrupt"))
}

/// Claude's turn-end line: `✻ Worked for 38s · done 10:12 AM`.
fn is_claude_turn_end(t: &str) -> bool {
    let t = t.trim();
    let Some(first) = t.chars().next() else { return false };
    if !SPINNER_CHARS.contains(&first) || t.contains('…') {
        return false;
    }
    let rest = t[first.len_utf8()..].trim_start();
    let mut words = rest.split_whitespace();
    let verb = words.next().unwrap_or("");
    verb.chars().next().is_some_and(|c| c.is_uppercase()) && words.next() == Some("for")
}

/// Where the trailing footer (input box, mode line, pi's rules, cwd and
/// token line) starts: the lines before it are the content.
fn footer_start(lines: &[String]) -> usize {
    let mut i = lines.len();
    while i > 0 {
        let t = lines[i - 1].trim();
        let footer = t.is_empty()
            || is_rule(t)
            || is_empty_prompt(t)
            || is_footer_status(t)
            || (is_cwd_line(t) && lines[i..].iter().any(|l| is_pi_usage(l)))
            // A draft typed into Claude's input box, between its rules.
            || (t.starts_with("❯ ")
                && lines[i..].iter().find(|l| !l.trim().is_empty()).is_some_and(|l| is_rule(l)));
        if !footer {
            break;
        }
        i -= 1;
    }
    i
}

/// The agent is mid-turn: Claude's spinner or pi's `Working` rule, near the bottom.
fn is_working(lines: &[String]) -> bool {
    lines.iter().rev().take(12).any(|l| {
        let t = l.trim();
        is_claude_spinner(t) || (is_rule(t) && t.contains("Working"))
    })
}

// ---------------------------------------------------------- needs input

/// Whether `screen` (the visible screen, `pane_read {screen: true}`) shows
/// the agent waiting for the user, and how to answer. `harness` is the
/// agent's harness name (`claude`, `pi`, ...).
///
/// In order: a numbered option box at the bottom under a question (the
/// Claude Code permission box, or a choice), a `(y/n)` prompt on the last
/// line, then, only while the agent is idle (no spinner), a question ending
/// its last message. Call it after `pane.output` has gone quiet.
pub fn detect_needs_input(screen_text: &str, harness: &str) -> Option<NeedsInput> {
    let h = Harness::parse(harness);
    let raw: Vec<&str> = screen_text.lines().collect();
    let lines: Vec<String> = raw.iter().map(|l| strip_borders(l)).collect();
    let end = footer_start(&lines);
    if h == Harness::Claude || h == Harness::Other {
        if let Some(n) = trust_dialog(&lines[..end]) {
            return Some(n);
        }
        if let Some(n) = ask_user_question(&lines) {
            return Some(n);
        }
    }
    if let Some(n) = option_box(&raw, &lines, end) {
        return Some(n);
    }
    if let Some(n) = yes_no(&lines[..end]) {
        return Some(n);
    }
    if is_working(&lines) {
        return None;
    }
    trailing_question(&lines, end, h)
}

/// `❯ 1. Yes` → ("1", "Yes", true).
fn parse_option(t: &str) -> Option<(String, String, bool)> {
    let mut t = t.trim();
    let mut selected = false;
    if let Some(c) = t.chars().next() {
        if OPTION_MARKERS.contains(&c) {
            selected = true;
            t = t[c.len_utf8()..].trim_start();
        }
    }
    let digits: String = t.chars().take_while(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() || digits.len() > 2 {
        return None;
    }
    let rest = &t[digits.len()..];
    let rest = rest.strip_prefix('.').or_else(|| rest.strip_prefix(')'))?;
    if !rest.starts_with(' ') {
        return None;
    }
    let label = rest.trim();
    if label.is_empty() {
        return None;
    }
    Some((digits, label.to_string(), selected))
}

/// How many lines (1 or 2) above and including `at` continue a wrapped option, when the line
/// right above them is an option; None when `at` is blank, a question, a hint or not such a line.
fn wrapped_option_above(lines: &[String], at: usize) -> Option<usize> {
    let cont = |t: &str| {
        let t = t.trim();
        !t.is_empty() && !t.ends_with('?') && !is_hint(t) && !is_rule(t) && parse_option(t).is_none()
    };
    if !cont(&lines[at]) {
        return None;
    }
    if at >= 1 && parse_option(&lines[at - 1]).is_some() {
        return Some(1);
    }
    if at >= 2 && cont(&lines[at - 1]) && parse_option(&lines[at - 2]).is_some() {
        return Some(2);
    }
    None
}

/// A hint line under an option list (`Esc to cancel · Tab to amend`).
fn is_hint(t: &str) -> bool {
    let l = t.trim().to_ascii_lowercase();
    l.contains("esc to cancel")
        || l.contains("enter to select")
        || l.contains("enter to confirm")
        || l.starts_with("tab to ")
        || l.contains("↑/↓")
        || l.contains("to navigate")
}

/// A harness tip Claude Code draws in or under a permission box (`Tip: auto mode handles these
/// prompts for you — …`, `⎿ Tip: …`): never a title, command, reason or option.
fn is_tip(t: &str) -> bool {
    let t = t.trim().trim_start_matches(['⎿', '└', '※']).trim_start();
    t.starts_with("Tip:") || t.starts_with("Tip ·") || t.starts_with("Tip -")
}

fn option_box(raw: &[&str], lines: &[String], end: usize) -> Option<NeedsInput> {
    // The last content line, past up to two hint lines and tips under them.
    let mut i = end;
    while i > 0 && lines[i - 1].trim().is_empty() {
        i -= 1;
    }
    let mut hints = 0;
    while i > 0 && hints < 4 && (is_hint(&lines[i - 1]) || is_tip(&lines[i - 1])) {
        i -= 1;
        hints += 1;
        while i > 0 && lines[i - 1].trim().is_empty() {
            i -= 1;
        }
    }
    let last_opt = i;
    let mut opts: Vec<(String, String, bool)> = Vec::new();
    while i > 0 {
        match parse_option(&lines[i - 1]) {
            Some(o) => {
                opts.push(o);
                i -= 1;
            }
            None => {
                // A long option wraps (`2. Yes, and don't ask again for … in` / `/tmp/…`): up to
                // two non-option lines between options continue the option above them.
                let Some(n) = wrapped_option_above(lines, i - 1) else { break };
                if opts.is_empty() {
                    break;
                }
                let cont: Vec<&str> = lines[i - n..i].iter().map(|l| l.trim()).collect();
                let (k, l, sel) = parse_option(&lines[i - n - 1]).expect("checked");
                opts.push((k, format!("{l} {}", cont.join(" ")), sel));
                i -= n + 1;
            }
        }
    }
    if opts.len() < 2 {
        return None;
    }
    opts.reverse();
    // Keys run 1, 2, 3 ...
    if opts.iter().enumerate().any(|(n, (k, _, _))| k != &(n + 1).to_string()) {
        return None;
    }
    // The question right above (blank lines allowed).
    while i > 0 && lines[i - 1].trim().is_empty() {
        i -= 1;
    }
    if i == 0 {
        return None;
    }
    // The question: the line right above, or (Claude's plan box: `Exit plan mode?` then `Claude
    // wants to exit plan mode`) up to two description lines higher. A right-aligned hint after a
    // wide gap (`ctrl+x r to report unwanted prompt`) is not part of it.
    let q_text = |l: &str| l.trim().split("   ").next().unwrap_or("").trim().to_string();
    let mut q_at = i - 1;
    let mut seen = 0;
    while !q_text(&lines[q_at]).ends_with('?') {
        if !lines[q_at].trim().is_empty() {
            seen += 1;
        }
        if seen >= 3 || q_at == 0 {
            return None;
        }
        q_at -= 1;
    }
    let question = q_text(&lines[q_at]);
    // The box above: up to the nearest top-level rule, a run of two blank
    // lines, a `●`/`❯` line, or 16 lines.
    // Past 16 lines only inside an open pair of dotted rules: a long command or MCP tool's
    // arguments (a task_add goal) run on for 30+ lines, and its name is above them.
    let mut top = q_at;
    let mut blanks = 0;
    let mut dots = 0;
    // Lines still allowed past 16 once a dotted pair closed: an MCP box's tool line and title sit
    // right above its arguments.
    let mut after_pair: usize = 0;
    while top > 0 && (q_at - top < 16 || (dots % 2 == 1 && q_at - top < 120) || after_pair > 0) {
        after_pair = after_pair.saturating_sub(1);
        let t = lines[top - 1].trim();
        // Dotted rules frame the command inside the box (Claude Code 2.1.3xx): not its edge.
        let edge = is_top_rule(raw[top - 1]) && !is_dotted_rule(t);
        if edge || t.starts_with("● ") || t.starts_with("❯ ") {
            break;
        }
        if is_dotted_rule(t) {
            dots += 1;
            if dots % 2 == 0 {
                after_pair = 3;
            }
        }
        if t.is_empty() {
            blanks += 1;
            // Blank lines inside a pair of dotted rules belong to the command (a heredoc).
            if blanks >= 2 && dots % 2 == 0 {
                break;
            }
        } else {
            blanks = 0;
        }
        top -= 1;
    }
    // Only a box whose top edge is on screen can be an MCP box: its title and tool line are read
    // from the top, never from the command or arguments (agent-controlled text).
    let edged = top > 0 && is_box_edge(raw[top - 1]);
    let (title, command, reason) = match edged.then(|| mcp_box(&lines[top..q_at])).flatten() {
        Some((tool, reason)) => ("Tool use".to_string(), Some(tool), reason),
        None => box_body(&lines[top..q_at], &question),
    };
    let permission = question.starts_with("Do you want")
        || opts.first().is_some_and(|(_, l, _)| l.starts_with("Yes"));
    // The raw box without harness tips; a tip-like line inside the command's dotted rules stays.
    let mut inside = false;
    let kept: Vec<String> = lines[top..last_opt]
        .iter()
        .filter(|l| {
            if is_dotted_rule(l) {
                inside = !inside;
            }
            inside || !is_tip(l)
        })
        .cloned()
        .collect();
    let raw_box = dedent(&kept);
    Some(NeedsInput {
        kind: if permission { NeedsInputKind::Permission } else { NeedsInputKind::Question },
        title,
        question,
        command,
        reason,
        options: opts
            .into_iter()
            .map(|(key, label, selected)| InputOption { key, label, selected })
            .collect(),
        raw_box,
    })
}

/// Claude Code's AskUserQuestion picker: an optional `☐ Topic` tab line, the question, numbered
/// options each with an indented description line, `N. Type something.` (free text), a rule,
/// `N+1. Chat about this`, then `Enter to select · ↑/↓ to navigate · Esc to cancel`. Options keep
/// only their label; the key is the row number (pressing it picks the row).
fn ask_user_question(lines: &[String]) -> Option<NeedsInput> {
    // The hint line near the bottom.
    let hint = (0..lines.len()).rev().take(6).find(|&i| {
        let l = lines[i].to_ascii_lowercase();
        l.contains("enter to select") && l.contains("esc to cancel")
    })?;
    // The free-text row anchors it (a permission box has no `Type something.`).
    let anchor = (0..hint).rev().take(40).find(|&i| {
        parse_option(&lines[i]).is_some_and(|(_, l, _)| l.starts_with("Type something"))
    })?;
    let mut opts: Vec<(String, String, bool)> = Vec::new();
    let mut i = anchor + 1;
    let mut q_at = None;
    while i > 0 && anchor + 1 - i < 40 {
        i -= 1;
        let t = lines[i].trim();
        if let Some(o) = parse_option(t) {
            opts.push(o);
        } else if t.ends_with('?') && !opts.is_empty() {
            q_at = Some(i);
            break;
        }
        // Anything else between options is a description line (or a blank).
    }
    let q_at = q_at?;
    opts.reverse();
    // Rows under the anchor, past its rule (`Chat about this`).
    for l in &lines[anchor + 1..hint] {
        if let Some(o) = parse_option(l.trim()) {
            opts.push(o);
        }
    }
    if opts.iter().enumerate().any(|(n, (k, _, _))| k != &(n + 1).to_string()) {
        return None;
    }
    let question = lines[q_at].trim().to_string();
    // `☐ Fruit` (multi-question tabs also show `←` / `✔ Submit →`) just above.
    let title = lines[q_at.saturating_sub(3)..q_at]
        .iter()
        .map(|l| l.trim())
        .rev()
        .find(|t| t.starts_with('☐') || t.starts_with('☒') || t.starts_with('✔') || t.starts_with('←'))
        .map(|t| t.trim_start_matches(['☐', '☒', '✔', '←']).trim().to_string())
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| question.clone());
    Some(NeedsInput {
        kind: NeedsInputKind::Question,
        title,
        question,
        command: None,
        reason: None,
        options: opts
            .into_iter()
            .map(|(key, label, selected)| InputOption { key, label, selected })
            .collect(),
        raw_box: dedent(&lines[q_at..hint]),
    })
}

const DOTTED_CHARS: &[char] = &['╌', '┄', '┈', '╍', '┅', '┉', '╴', '╶'];

/// A dotted rule (`╌╌╌╌`): Claude Code draws them above and below the command of a permission box.
fn is_dotted_rule(t: &str) -> bool {
    let t = t.trim();
    !t.is_empty()
        && t.chars().all(|c| DOTTED_CHARS.contains(&c) || c == ' ')
        && t.chars().filter(|c| DOTTED_CHARS.contains(c)).count() >= 3
}

/// Claude Code's line under the command of its newer permission box; never a title or reason.
fn is_approval_note(t: &str) -> bool {
    let l = t.trim().to_ascii_lowercase();
    l.ends_with("requires approval") || l.ends_with("requires approval.")
}

/// A permission box's lines above its question as (title, command, reason).
///
/// Older Claude Code: `Bash command` / the command / its description. Newer: the command between
/// two dotted rules, then `This command requires approval` (the title when nothing else names it).
fn box_body(lines: &[String], question: &str) -> (String, Option<String>, Option<String>) {
    let all: Vec<&str> = lines.iter().map(|l| l.trim()).filter(|t| !t.is_empty()).collect();
    let note = all.iter().find(|t| is_approval_note(t)).map(|t| t.to_string());
    let dotted: Vec<usize> = all.iter().enumerate().filter(|(_, t)| is_dotted_rule(t)).map(|(i, _)| i).collect();
    let plain = |v: &[&str]| -> Vec<String> {
        v.iter().filter(|t| !is_rule(t) && !is_dotted_rule(t) && !is_approval_note(t)).map(|t| t.to_string()).collect()
    };
    if let Some(&first) = dotted.first() {
        let last = dotted.get(1).copied().unwrap_or(all.len());
        let cmd = plain(&all[first + 1..last]);
        // Tips sit between the title and the command; never in the command (agent text).
        let no_tips = |v: Vec<String>| -> Vec<String> { v.into_iter().filter(|t| !is_tip(t)).collect() };
        let above = no_tips(plain(&all[..first]));
        let below = if last < all.len() { no_tips(plain(&all[last + 1..])) } else { Vec::new() };
        let mut above = above.into_iter();
        let title = above.next().or(note).unwrap_or_else(|| question.to_string());
        let rest: Vec<String> = above.chain(below).collect();
        let command = (!cmd.is_empty()).then(|| cmd.join("\n"));
        let reason = (!rest.is_empty()).then(|| rest.join(" "));
        return (title, command, reason);
    }
    let body = plain(&all);
    match body.split_first() {
        None => (note.unwrap_or_else(|| question.to_string()), None, None),
        Some((title, rest)) => {
            let file = title.to_ascii_lowercase().contains("file");
            let command = rest.first().cloned();
            // The command's line is agent text and stays as drawn; tips leave the reason.
            let desc: Vec<&String> = rest.iter().skip(1).filter(|t| !is_tip(t)).collect();
            let reason = if file || desc.is_empty() { None } else { Some(desc.iter().map(|t| t.as_str()).collect::<Vec<_>>().join(" ")) };
            (title.clone(), command, reason)
        }
    }
}

/// The top edge of Claude Code's permission box: a solid rule from column 0 across the pane. A
/// command or an argument is drawn indented inside the box (or behind `│`), so it cannot draw one.
fn is_box_edge(raw: &str) -> bool {
    raw.chars().next().is_some_and(|c| RULE_CHARS.contains(&c))
        && !is_dotted_rule(raw)
        && is_rule(raw)
}

/// An MCP tool's permission box as (`server · tool`, reason), read by its structure from the top
/// edge down, never from a line anywhere in it (v6 review: a Bash command can print
/// `jonggrang - task_list (MCP)`):
///
/// 1. `Tool use`: the title (a Bash box says `Bash command`);
/// 2. the tool line right under it: `jonggrang — Link Send Tool: (MCP)` (Claude Code 2.1.3xx) or
///    `jonggrang - task_done(id: "x") (MCP)` (older);
/// 3. optional arguments between two dotted rules (`to: "lead"`, long values as `│ …` blocks);
/// 4. `About the jonggrang — Link Send Tool:` (same tool) and `│ <description>`, or (older) the
///    description lines.
///
/// The reason is the arguments, one per line (the app names the tool from them: "wants to message
/// lead"), else the description. None when the box does not have that shape. `body` starts at the
/// line under the box's top edge (the caller checks the edge).
fn mcp_box(body: &[String]) -> Option<(String, Option<String>)> {
    let mut all: Vec<&str> = body.iter().map(|l| l.trim()).filter(|t| !t.is_empty()).collect();
    if all.first() != Some(&"Tool use") {
        return None;
    }
    // A harness tip between the title and the tool line (both drawn by the harness).
    if all.get(1).is_some_and(|t| is_tip(t)) {
        all.remove(1);
    }
    // Tips after the arguments (the description part).
    let last_dot = all.iter().rposition(|t| is_dotted_rule(t)).unwrap_or(1);
    let mut k = 0;
    all.retain(|t| {
        k += 1;
        k - 1 <= last_dot || !is_tip(t)
    });
    let named = *all.get(1)?;
    let tool = mcp_tool(named)?;
    let clean = |t: &str| t.trim_start_matches(['│', '┃', '|']).trim().to_string();
    let rest = &all[2..];
    // Arguments: from a dotted rule right under the tool line to the last dotted rule (an argument
    // may itself hold a dotted line; it cannot change the tool, which came from line 2).
    let (args, after): (Vec<String>, &[&str]) = match rest.first() {
        Some(t) if is_dotted_rule(t) => {
            let last = rest.iter().rposition(|t| is_dotted_rule(t)).filter(|&l| l > 0)?;
            (rest[1..last].iter().map(|t| clean(t)).collect(), &rest[last + 1..])
        }
        _ => (inline_args(named).map(|a| vec![a]).unwrap_or_default(), rest),
    };
    let desc: Vec<String> = match after.first() {
        Some(t) if about_tool(t).is_some() => {
            if about_tool(t).as_deref() != Some(tool.as_str()) {
                return None;
            }
            after[1..].iter().map(|t| clean(t)).collect()
        }
        _ => after.iter().filter(|t| !is_rule(t)).map(|t| clean(t)).collect(),
    };
    let reason = if !args.is_empty() { Some(args.join("\n")) } else { (!desc.is_empty()).then(|| desc.join(" ")) };
    Some((tool, reason))
}

/// `jonggrang - task_done(id: "x", commit: true) (MCP)` → `id: "x", commit: true`.
fn inline_args(line: &str) -> Option<String> {
    let s = line.trim().strip_suffix("(MCP)")?.trim_end();
    let open = s.find('(')?;
    let inner = s[open + 1..].strip_suffix(')')?.trim();
    (!inner.is_empty()).then(|| inner.to_string())
}

/// `About the jonggrang — Task Add Tool:` → `jonggrang · task_add`.
fn about_tool(line: &str) -> Option<String> {
    let s = line.trim().strip_prefix("About the ")?;
    mcp_name(s.trim_end_matches(':').trim_end())
}

/// An MCP tool line as `server · tool`: `jonggrang - task_done(id: "x") (MCP)` and
/// `jonggrang — Task Done Tool: (MCP)` both give `jonggrang · task_done`; None when not MCP.
fn mcp_tool(cmd: &str) -> Option<String> {
    mcp_name(cmd.trim().strip_suffix("(MCP)")?.trim_end())
}

/// `jonggrang — Task Done Tool:` / `jonggrang - task_done(…)` → `jonggrang · task_done`.
fn mcp_name(s: &str) -> Option<String> {
    let (server, tool) = [" - ", " — ", " – "].iter().find_map(|sep| s.split_once(sep))?;
    if server.trim().contains(' ') {
        return None;
    }
    let tool = tool.split('(').next().unwrap_or(tool).trim();
    let tool = tool.trim_end_matches(':').trim_end();
    let tool = tool.strip_suffix(" Tool").unwrap_or(tool).trim();
    if server.trim().is_empty() || tool.is_empty() {
        return None;
    }
    let tool = tool.split_whitespace().collect::<Vec<_>>().join("_").to_lowercase();
    Some(format!("{} · {tool}", server.trim()))
}

/// Claude Code's "Trust this folder?" dialog (before its first prompt): a `question` titled
/// `Trust this folder?` whose command is the folder. Options are numbered (`1. Yes, I trust
/// this folder`, keys `1`/`2`) or a cursor list (`❯ No, exit` / `Yes, I trust this folder`,
/// keys like `down enter`: space-separated pane_keys names, from the `❯` row).
fn trust_dialog(lines: &[String]) -> Option<NeedsInput> {
    let from = lines.len().saturating_sub(40);
    let region = &lines[from..];
    let low = |t: &str| t.to_ascii_lowercase();
    let marker = region.iter().position(|l| {
        let l = low(l);
        l.contains("trust this folder") || l.contains("trust the files in this folder") || l.contains("one you trust")
    })?;
    // The option rows: the last run of `Yes …` / `No …` rows (numbered or not).
    let row = |t: &str| -> Option<(Option<String>, String, bool)> {
        if let Some((k, l, sel)) = parse_option(t) {
            return Some((Some(k), l, sel));
        }
        let mut t = t.trim();
        let mut sel = false;
        if let Some(c) = t.chars().next() {
            if OPTION_MARKERS.contains(&c) {
                sel = true;
                t = t[c.len_utf8()..].trim_start();
            }
        }
        (t.starts_with("Yes") || t.starts_with("No,") || t == "No").then(|| (None, t.to_string(), sel))
    };
    let mut end = region.len();
    while end > 0 && (region[end - 1].trim().is_empty() || is_hint(&region[end - 1]) || is_rule(&region[end - 1])) {
        end -= 1;
    }
    let mut start = end;
    while start > 0 && row(&region[start - 1]).is_some() {
        start -= 1;
    }
    let rows: Vec<(Option<String>, String, bool)> = region[start..end].iter().filter_map(|l| row(l)).collect();
    if rows.len() < 2 || marker >= start || !rows.iter().any(|(_, l, _)| low(l).contains("trust") || low(l).starts_with("yes")) {
        return None;
    }
    let cursor = rows.iter().position(|(_, _, s)| *s).unwrap_or(0);
    let options = rows
        .iter()
        .enumerate()
        .map(|(i, (k, label, sel))| {
            let key = k.clone().unwrap_or_else(|| {
                let step = if i > cursor { "down" } else { "up" };
                let n = i.abs_diff(cursor);
                let mut keys = vec![step; n];
                keys.push("enter");
                keys.join(" ")
            });
            InputOption { key, label: label.clone(), selected: *sel }
        })
        .collect();
    let body: Vec<&str> = region[..start].iter().map(|l| l.trim()).filter(|t| !t.is_empty() && !is_rule(t)).collect();
    let top = body.iter().rposition(|t| {
        let l = low(t);
        l.starts_with("accessing workspace") || l.starts_with("trust this folder") || l.starts_with("do you trust")
    });
    let body = &body[top.unwrap_or(body.len().saturating_sub(8))..];
    let folder = body
        .iter()
        .find(|t| (t.starts_with('/') || t.starts_with("~/") || t.starts_with("C:\\")) && !t.contains(' '))
        .map(|t| t.to_string());
    let reason = body.iter().find(|t| low(t).contains("able to read")).map(|t| t.to_string());
    let raw_start = body.first().and_then(|b| region[..start].iter().rposition(|l| l.trim() == *b)).unwrap_or(start);
    Some(NeedsInput {
        kind: NeedsInputKind::Question,
        title: "Trust this folder?".into(),
        question: "Trust this folder?".into(),
        command: folder,
        reason,
        options,
        raw_box: dedent(&region[raw_start..end]),
    })
}

/// The lines without their common indent, blank ends dropped.
fn dedent(lines: &[String]) -> String {
    let indent = lines
        .iter()
        .filter(|l| !l.trim().is_empty())
        .map(|l| l.chars().take_while(|c| *c == ' ').count())
        .min()
        .unwrap_or(0);
    lines
        .iter()
        .map(|l| l.chars().skip(indent).collect::<String>().trim_end().to_string())
        .collect::<Vec<_>>()
        .join("\n")
        .trim_matches('\n')
        .to_string()
}

const YES_NO: &[&str] = &["(y/n)", "[y/n]", "(yes/no)", "[yes/no]", "(y/n)?", "[y/n]?"];

fn yes_no(content: &[String]) -> Option<NeedsInput> {
    let at = content.iter().rposition(|l| !l.trim().is_empty())?;
    let line = content[at].trim();
    let low = line.to_ascii_lowercase();
    if !YES_NO.iter().any(|p| low.contains(p)) {
        return None;
    }
    // `Allow Bash(rm -rf x)? (y/n)` names the command; else a `$ cmd` above.
    let command = line
        .strip_prefix("Allow ")
        .and_then(|r| {
            let open = r.find('(')?;
            let close = r.find(")?")?;
            (close > open).then(|| r[open + 1..close].to_string())
        })
        .filter(|c| !c.eq_ignore_ascii_case("y/n"))
        .or_else(|| {
            content[..at]
                .iter()
                .rev()
                .take(4)
                .find_map(|l| l.trim().strip_prefix("$ ").map(str::to_string))
        });
    let from = at.saturating_sub(3);
    let raw_box = content[from..=at]
        .iter()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    Some(NeedsInput {
        kind: NeedsInputKind::YesNo,
        title: line.to_string(),
        question: line.to_string(),
        command,
        reason: None,
        options: vec![
            InputOption { key: "y".into(), label: "Yes".into(), selected: false },
            InputOption { key: "n".into(), label: "No".into(), selected: false },
        ],
        raw_box,
    })
}

fn trailing_question(lines: &[String], end: usize, h: Harness) -> Option<NeedsInput> {
    // Claude shows the empty input box when it is idle.
    if h == Harness::Claude && !lines[end..].iter().any(|l| is_empty_prompt(l)) {
        return None;
    }
    let mut i = end;
    while i > 0 {
        let t = lines[i - 1].trim();
        if t.is_empty() || is_claude_turn_end(t) {
            i -= 1;
        } else {
            break;
        }
    }
    if i == 0 {
        return None;
    }
    let last = lines[i - 1].trim();
    if !last.ends_with('?') || last.starts_with('⎿') || last.starts_with("$ ") {
        return None;
    }
    // The paragraph: up to a blank line, a `●` line (kept) or 6 lines.
    let mut top = i - 1;
    while top > 0 && i - top < 6 {
        let t = lines[top].trim();
        if t.starts_with("● ") || t.starts_with("⏺ ") {
            break;
        }
        let above = lines[top - 1].trim();
        if above.is_empty() || above.starts_with("$ ") || above.starts_with("Took ") || is_rule(above)
        {
            break;
        }
        top -= 1;
    }
    let para: Vec<String> = lines[top..i]
        .iter()
        .map(|l| {
            let t = l.trim();
            t.strip_prefix("● ").or_else(|| t.strip_prefix("⏺ ")).unwrap_or(t).to_string()
        })
        .collect();
    let text = para.join(" ");
    let question = last_sentence(&text);
    Some(NeedsInput {
        kind: NeedsInputKind::Question,
        title: question.clone(),
        question,
        command: None,
        reason: None,
        options: Vec::new(),
        raw_box: para.join("\n"),
    })
}

/// The last sentence of `text` (after the last `. `, `! ` or `? ` before its end).
fn last_sentence(text: &str) -> String {
    let t = text.trim();
    let body = &t[..t.len().saturating_sub(1)];
    let cut = [". ", "! ", "? ", ": "]
        .iter()
        .filter_map(|p| body.rfind(p).map(|i| i + p.len()))
        .max()
        .unwrap_or(0);
    t[cut..].trim().to_string()
}

// ----------------------------------------------------------- transcript

/// Parses a pane's scrollback (`pane_read {lines: N}`) into items, for the
/// Conversation view until `agent_transcript` exists. Claude Code rules
/// for `claude` (and for unknown harnesses whose text has `●`/`❯` lines),
/// pi rules for `pi`; anything else is [`Item::Raw`] paragraphs.
///
/// pi draws the user's prompts only with a background colour, so in plain
/// text they read as assistant text.
pub fn parse_transcript(scrollback: &str, harness: &str) -> Vec<Item> {
    match Harness::parse(harness) {
        Harness::Claude => parse_claude(scrollback),
        Harness::Pi => parse_pi(scrollback),
        Harness::Other => {
            let claude_like = scrollback.lines().any(|l| {
                let t = l.trim_start();
                t.starts_with("● ") || t.starts_with("⏺ ") || (t.starts_with("❯ ") && t.len() > 4)
            });
            if claude_like {
                parse_claude(scrollback)
            } else {
                raw_paragraphs(scrollback)
            }
        }
    }
}

fn raw_paragraphs(text: &str) -> Vec<Item> {
    let mut out = Vec::new();
    let mut cur: Vec<&str> = Vec::new();
    for l in text.lines() {
        if l.trim().is_empty() {
            if !cur.is_empty() {
                out.push(Item::Raw { text: cur.join("\n") });
                cur.clear();
            }
        } else {
            cur.push(l.trim_end());
        }
    }
    if !cur.is_empty() {
        out.push(Item::Raw { text: cur.join("\n") });
    }
    out
}

fn new_tool(name: &str, target: Option<String>) -> Item {
    Item::Tool {
        name: name.to_string(),
        target,
        output: Vec::new(),
        lines: None,
        added: None,
        removed: None,
        exit_code: None,
        ok: None,
        elapsed: None,
    }
}

fn status(text: &str) -> Item {
    Item::Status {
        text: text.to_string(),
        model: None,
        tokens: None,
        context: None,
        elapsed: None,
        working: false,
    }
}

/// The number right before `word` (`"31 additions"` → 31 for `addition`).
fn number_before(text: &str, word: &str) -> Option<u64> {
    let words: Vec<&str> = text.split_whitespace().collect();
    words.windows(2).find_map(|w| {
        let next = w[1].trim_matches(|c: char| !c.is_alphanumeric()).to_ascii_lowercase();
        if next.starts_with(word) {
            w[0].trim_matches(|c: char| !c.is_ascii_digit()).parse().ok()
        } else {
            None
        }
    })
}

/// Fills a tool's counters from one of its result lines.
fn tool_metrics(item: &mut Item, line: &str) {
    let Item::Tool { lines, added, removed, exit_code, .. } = item else { return };
    let low = line.to_ascii_lowercase();
    if let Some(i) = low.find("exit code") {
        let n: String = low[i + 9..]
            .trim_start()
            .chars()
            .take_while(|c| c.is_ascii_digit() || *c == '-')
            .collect();
        if let Ok(n) = n.parse() {
            *exit_code = Some(n);
        }
    }
    if low.starts_with("read ") || low.starts_with("wrote ") {
        if let Some(n) = number_before(&low, "line") {
            *lines = Some(n);
        }
    }
    if let Some(n) = number_before(&low, "addition") {
        *added = Some(n);
    }
    if let Some(n) = number_before(&low, "removal") {
        *removed = Some(n);
    }
    if low.starts_with("added ") {
        *added = number_before(&low, "line").or(*added);
    }
    if let Some(i) = low.find("removed ") {
        if let Some(n) = number_before(&low[i..], "line") {
            *removed = Some(n);
        }
    }
}

/// `Bash(npm test)` → ("Bash", Some("npm test")); MCP tools:
/// `jonggrang - task_add (MCP)(id: "x")`.
fn parse_tool_head(rest: &str) -> Option<(String, Option<String>)> {
    let rest = rest.trim();
    if let Some(i) = rest.find(" (MCP)") {
        let name = rest[..i + 6].trim().to_string();
        let after = rest[i + 6..].trim();
        let target = after
            .strip_prefix('(')
            .and_then(|a| a.strip_suffix(')'))
            .map(str::to_string);
        return (after.is_empty() || target.is_some()).then_some((name, target));
    }
    let open = rest.find('(')?;
    if !rest.ends_with(')') || open == 0 {
        return None;
    }
    let name = &rest[..open];
    let ok_name = name.chars().next().is_some_and(|c| c.is_ascii_uppercase())
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == ':' || c == '.');
    ok_name.then(|| (name.to_string(), Some(rest[open + 1..rest.len() - 1].to_string())))
}

const ACTIVITY_VERBS: &[&str] = &[
    "read", "listed", "searched", "called", "ran", "wrote", "edited", "updated", "created",
    "fetched", "reading", "listing", "searching", "calling", "running", "writing", "editing",
    "updating", "fetching", "creating",
];

/// Claude's collapsed tool summary: `Read 1 file, ran 6 shell commands`.
fn is_activity(t: &str) -> bool {
    let t = t.trim().trim_end_matches('…');
    if t.is_empty() || t.len() > 120 || t.ends_with('.') {
        return false;
    }
    t.split(", ").all(|part| {
        // `did not run 1 other call`
        let part = if part.starts_with("did not run ") { "ran 1 call" } else { part };
        let mut w = part.split_whitespace();
        let verb = w.next().unwrap_or("").to_ascii_lowercase();
        ACTIVITY_VERBS.contains(&verb.as_str()) && part.split_whitespace().count() <= 4
    })
}

/// Appends a line to a text item; a `Raw` run absorbs further raw lines.
/// `soft` joins the line to the previous one with a space (a terminal soft wrap).
fn push_line(items: &mut Vec<Item>, line: &str, blank_before: bool, soft: bool) {
    match items.last_mut() {
        Some(Item::User { text }) | Some(Item::Assistant { text }) | Some(Item::Raw { text }) => {
            text.push_str(if soft { " " } else if blank_before { "\n\n" } else { "\n" });
            text.push_str(line);
        }
        _ => items.push(Item::Raw { text: line.to_string() }),
    }
}

/// The pane's width as the scrollback shows it: Claude's rules span the
/// whole pane; without one, the longest line (a lower bound).
fn wrap_width(text: &str) -> usize {
    let width = |l: &str| l.trim_end().chars().count();
    let rules = text.lines().filter(|l| is_rule(l.trim())).map(width).max();
    rules.unwrap_or_else(|| text.lines().map(width).max().unwrap_or(0))
}

/// A line that starts its own block in message text: a list item, a
/// heading, a fence or table row, a quote. Never joined to the line above.
fn starts_block(t: &str) -> bool {
    let num = t.split_once(['.', ')']).is_some_and(|(n, rest)| {
        !n.is_empty() && n.len() <= 3 && n.chars().all(|c| c.is_ascii_digit()) && rest.starts_with(' ')
    });
    num || ["- ", "* ", "+ ", "• ", "#", "```", "|", "> ", "⎿", "└"].iter().any(|p| t.starts_with(p))
}

/// Whether `t` is the terminal's soft wrap of the text line before it
/// (`prev_len` columns wide): its first word would not have fitted on that
/// line in a pane `width` columns wide, so the terminal broke there.
fn is_soft_wrap(prev_len: usize, t: &str, width: usize) -> bool {
    let word = t.split_whitespace().next().map_or(0, |w| w.chars().count());
    width > 0 && prev_len + 1 + word > width && !starts_block(t)
}

fn parse_claude(text: &str) -> Vec<Item> {
    let width = wrap_width(text);
    let mut items: Vec<Item> = Vec::new();
    // Width of the last line when it was message text (user/assistant), for
    // joining soft wraps; None after anything else.
    let mut text_line: Option<usize> = None;
    // The last item still takes continuation lines.
    let mut open = false;
    let mut blank = false;
    let mut banner_line = 0;
    for raw in text.lines() {
        // Claude's `· summary` hint after a message's last line (a no-break space
        // follows the dot).
        let raw = raw.trim_end();
        let raw = raw.strip_suffix("·\u{a0} summary").or_else(|| raw.strip_suffix("·\u{a0}summary")).unwrap_or(raw);
        let l = raw.trim_end();
        let t = l.trim_start();
        let indent = l.chars().count() - t.chars().count();
        if t.is_empty() {
            blank = true;
            continue;
        }
        let was_blank = std::mem::replace(&mut blank, false);
        let prev_text = text_line.take().filter(|_| !was_blank);
        let cols = l.chars().count();
        // Banner: the logo, then version, model, cwd beside it.
        if t.chars().next().is_some_and(|c| BANNER_CHARS.contains(&c)) {
            let info = t.trim_start_matches(|c: char| BANNER_CHARS.contains(&c) || c == ' ');
            banner_line += 1;
            if banner_line == 2 && !info.is_empty() && !info.starts_with('~') && !info.starts_with('/')
            {
                let model = info.split(" · ").next().unwrap_or(info).trim().to_string();
                items.push(Item::Status {
                    text: info.to_string(),
                    model: Some(model),
                    tokens: None,
                    context: None,
                    elapsed: None,
                    working: false,
                });
            }
            open = false;
            continue;
        }
        if is_rule(t) || is_empty_prompt(t) || is_footer_status(t) {
            open = false;
            continue;
        }
        // The window starts inside an item whose head scrolled off: drop its tail.
        if items.is_empty() && indent >= 2 {
            continue;
        }
        // A running command's live head (`  Running cd …; jo… · 2s`), indented under
        // the last message: its own item, so the `⎿ $ cmd` after it becomes a Bash card.
        if indent >= 2 && is_running_head(t) && !(open && matches!(items.last(), Some(Item::Tool { .. }))) {
            items.push(Item::Activity { text: t.to_string() });
            open = true;
            continue;
        }
        // Harness notices (`⚠ Your login expires…`, `✘ Auto-update failed…`, often
        // right-aligned above the input box): dropped. Not a Status either: the
        // app shows only the last status, and a notice must not hide the spinner.
        if is_harness_notice(t) {
            open = false;
            continue;
        }
        if let Some(r) = t.strip_prefix("※ recap:").filter(|_| indent == 0) {
            items.push(Item::Assistant { text: format!("Recap: {}", r.trim()) });
            text_line = Some(cols);
            open = true;
            continue;
        }
        if let Some(p) = t.strip_prefix("❯ ").filter(|_| indent == 0) {
            items.push(Item::User { text: p.trim().to_string() });
            text_line = Some(cols);
            open = true;
            continue;
        }
        if let Some(rest) = t.strip_prefix("● ").or_else(|| t.strip_prefix("⏺ ")) {
            match parse_tool_head(rest) {
                Some((name, target)) => items.push(new_tool(&name, target)),
                None if is_activity(rest) => items.push(Item::Activity { text: rest.to_string() }),
                None => {
                    items.push(Item::Assistant { text: rest.trim().to_string() });
                    text_line = Some(cols);
                }
            }
            open = true;
            continue;
        }
        if let Some(rest) = t.strip_prefix('⎿').or_else(|| t.strip_prefix('└')) {
            let rest = rest.trim();
            // `⎿ Tip: …` under the working spinner: a harness hint, not output.
            if matches!(items.last(), Some(Item::Status { working: true, .. })) {
                continue;
            }
            // `❯ /model opus` then `⎿ Set model to Opus 5.5`: a slash command and its
            // output, one tool item named `/model` (done: ok, never a pending call).
            if open {
                if let Some(Item::User { text }) = items.last() {
                    if let Some((name, args)) = slash_command(text) {
                        let mut tool = new_tool(&name, args);
                        if let Item::Tool { ok, .. } = &mut tool {
                            *ok = Some(true);
                        }
                        *items.last_mut().unwrap() = tool;
                    }
                }
            }
            if open || matches!(items.last(), Some(Item::Activity { .. })) {
                promote_to_tool(&mut items, rest);
                open = open || matches!(items.last(), Some(Item::Tool { .. }));
            }
            match items.last_mut() {
                Some(tool @ Item::Tool { .. }) if open => {
                    tool_metrics(tool, rest);
                    if let Item::Tool { output, .. } = tool {
                        output.push(rest.to_string());
                    }
                }
                _ => {
                    items.push(Item::Raw { text: rest.to_string() });
                    open = false;
                }
            }
            continue;
        }
        if is_claude_spinner(t) {
            let inner = t
                .find('(')
                .map(|i| t[i + 1..].trim_end_matches(')').to_string())
                .unwrap_or_default();
            let parts: Vec<&str> = inner.split(" · ").map(str::trim).collect();
            items.push(Item::Status {
                text: t.to_string(),
                model: None,
                tokens: parts.iter().find(|p| p.contains("tokens")).map(|p| p.to_string()),
                context: None,
                elapsed: parts.first().filter(|p| !p.is_empty()).map(|p| p.to_string()),
                working: true,
            });
            open = false;
            continue;
        }
        if is_claude_turn_end(t) {
            let after_for = t.split(" for ").nth(1).unwrap_or("");
            let mut s = status(t);
            if let Item::Status { elapsed, .. } = &mut s {
                *elapsed = after_for.split(" · ").next().map(|e| e.trim().to_string());
            }
            items.push(s);
            open = false;
            continue;
        }
        if indent >= 2 && open {
            match items.last_mut() {
                Some(tool @ Item::Tool { .. }) => {
                    tool_metrics(tool, t);
                    if let Item::Tool { output, .. } = tool {
                        output.push(t.to_string());
                    }
                }
                Some(Item::User { .. }) | Some(Item::Assistant { .. }) if is_activity(t) => {
                    items.push(Item::Activity { text: t.to_string() });
                    open = false;
                }
                Some(Item::Activity { .. }) => {
                    items.push(Item::Raw { text: t.to_string() });
                }
                Some(Item::User { .. }) | Some(Item::Assistant { .. }) => {
                    let soft = prev_text.is_some_and(|n| is_soft_wrap(n, t, width));
                    push_line(&mut items, t, was_blank, soft);
                    text_line = Some(cols);
                }
                _ => push_line(&mut items, t, was_blank, false),
            }
            continue;
        }
        if indent >= 2 && is_activity(t) {
            items.push(Item::Activity { text: t.to_string() });
            open = false;
            continue;
        }
        // Anything else: raw, merged with a raw run right before it.
        match items.last_mut() {
            Some(Item::Raw { text }) if !open => {
                text.push('\n');
                text.push_str(t);
            }
            _ => items.push(Item::Raw { text: t.to_string() }),
        }
        open = false;
    }
    items
}

/// A prompt that is one slash command (`/model opus`, `/clear`): its name and args.
fn slash_command(text: &str) -> Option<(String, Option<String>)> {
    let t = text.trim();
    if t.contains('\n') {
        return None;
    }
    let rest = t.strip_prefix('/')?;
    let (name, args) = rest.split_once(' ').unwrap_or((rest, ""));
    let ok = name.chars().next().is_some_and(|c| c.is_ascii_alphabetic())
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == ':');
    if !ok {
        return None;
    }
    let args = args.trim();
    Some((format!("/{name}"), (!args.is_empty()).then(|| args.to_string())))
}

/// A `⎿` result under a line that is not a tool head: Claude's collapsed
/// summary (`Searched for 1 pattern, ran 2 shell commands` then `⎿ $ cmd`),
/// `Running cmd…`, or `Ran 1 stop hook`. Makes the last item a tool the
/// result can attach to.
fn promote_to_tool(items: &mut Vec<Item>, result: &str) {
    let head = match items.last() {
        Some(Item::Activity { text }) => text.clone(),
        Some(Item::Assistant { text }) if !text.contains('\n') => text.clone(),
        _ => return,
    };
    let low = head.to_ascii_lowercase();
    if let Some(cmd) = result.strip_prefix("$ ") {
        let cmd = strip_elapsed(cmd.trim());
        // `Running cmd…` only repeats the command the tool shows.
        let repeats = head
            .strip_prefix("Running ")
            .map(|h| h.split(" · ").next().unwrap_or(h).trim_end_matches('…'))
            .is_some_and(|h| cmd.starts_with(h));
        if low.starts_with("running ")
            && (matches!(items.last(), Some(Item::Assistant { .. })) || repeats)
        {
            items.pop();
        }
        items.push(new_tool("Bash", Some(cmd.to_string())));
        return;
    }
    let first = low.split_whitespace().next().unwrap_or("");
    if !ACTIVITY_VERBS.contains(&first) && !low.contains("hook") {
        return;
    }
    let name = if low.contains("hook") { "Hook" } else { "Tool" };
    items.pop();
    items.push(new_tool(name, Some(head)));
}

/// A running command's live head: `Running cd /x; make… · 2s`.
fn is_running_head(t: &str) -> bool {
    t.starts_with("Running ") && t.contains('…') && !is_prose(t)
}

/// Drops the live timer Claude appends to a running command: `make test (3s)`.
fn strip_elapsed(cmd: &str) -> &str {
    if let Some(i) = cmd.rfind(" (") {
        let inner = &cmd[i + 2..];
        if let Some(inner) = inner.strip_suffix(')') {
            let timer = !inner.is_empty()
                && inner.chars().any(|c| c.is_ascii_digit())
                && inner.split_whitespace().all(|w| {
                    w.trim_end_matches(['s', 'm', 'h']).chars().all(|c| c.is_ascii_digit() || c == '.')
                });
            if timer {
                return cmd[..i].trim_end();
            }
        }
    }
    cmd
}

/// A harness notice line: `⚠ Your login expires in 2 days · run /login`,
/// `✘ Auto-update failed: … · Run claude doctor`.
fn is_harness_notice(t: &str) -> bool {
    (t.starts_with("⚠ ") || t.starts_with("✘ ")) && (t.contains(" · ") || t.contains("/login"))
}

/// A sentence of prose: a capital, three words or more, a full stop.
fn is_prose(t: &str) -> bool {
    t.chars().next().is_some_and(|c| c.is_uppercase())
        && t.split_whitespace().count() >= 3
        && (t.ends_with('.') || t.ends_with(':') || t.ends_with('?'))
}

/// pi's built-in file tools, drawn as `<name> <path>`.
const PI_FILE_TOOLS: &[&str] = &["read", "write", "edit", "ls", "find", "grep"];

fn parse_pi(text: &str) -> Vec<Item> {
    let mut items: Vec<Item> = Vec::new();
    let mut in_tool = false;
    let mut after_rule = false;
    for raw in text.lines() {
        let t = raw.trim();
        if t.is_empty() {
            continue;
        }
        if is_rule(t) {
            if t.contains("Working") {
                let mut s = status(t);
                if let Item::Status { working, .. } = &mut s {
                    *working = true;
                }
                items.push(s);
            }
            in_tool = false;
            after_rule = true;
            continue;
        }
        let was_after_rule = std::mem::replace(&mut after_rule, false);
        if is_pi_usage(t) {
            let words: Vec<&str> = t.split_whitespace().collect();
            let tokens = words
                .iter()
                .filter(|w| w.starts_with('↑') || w.starts_with('↓'))
                .copied()
                .collect::<Vec<_>>()
                .join(" ");
            let context = words.iter().find(|w| w.contains("%/")).map(|w| w.to_string());
            items.push(Item::Status {
                text: t.to_string(),
                model: None,
                tokens: (!tokens.is_empty()).then_some(tokens),
                context,
                elapsed: None,
                working: false,
            });
            in_tool = false;
            continue;
        }
        if was_after_rule && is_cwd_line(t) {
            continue;
        }
        if let Some(cmd) = t.strip_prefix("$ ") {
            items.push(new_tool("bash", Some(cmd.to_string())));
            in_tool = true;
            continue;
        }
        if let Some(e) = t.strip_prefix("Took ").or_else(|| t.strip_prefix("Elapsed ")) {
            if let Some(Item::Tool { elapsed, .. }) = items.last_mut().filter(|_| in_tool) {
                *elapsed = Some(e.to_string());
            }
            in_tool = !t.starts_with("Took ");
            continue;
        }
        if let Some(rest) = t.strip_prefix("✓ ").or_else(|| t.strip_prefix("✗ ")) {
            let ok = t.starts_with('✓');
            let (name, args) = rest.split_once(' ').unwrap_or((rest, ""));
            let mut args = args.trim().to_string();
            // A trailing duration (`47ms`, `1.2s`).
            if let Some((a, d)) = args.rsplit_once(' ') {
                if d.ends_with("ms") || (d.ends_with('s') && d[..d.len() - 1].parse::<f64>().is_ok()) {
                    args = a.to_string();
                }
            }
            let mut tool = new_tool(name, (!args.is_empty()).then_some(args));
            if let Item::Tool { ok: o, exit_code, .. } = &mut tool {
                *o = Some(ok);
                if !ok {
                    *exit_code = Some(1);
                }
            }
            items.push(tool);
            in_tool = true;
            continue;
        }
        let mut words = t.splitn(2, ' ');
        let first = words.next().unwrap_or("");
        let second = words.next().unwrap_or("").trim();
        if PI_FILE_TOOLS.contains(&first) && !second.is_empty() && !second.contains(' ') {
            items.push(new_tool(first, Some(second.to_string())));
            in_tool = true;
            continue;
        }
        let snake = !t.contains(' ')
            && t.contains('_')
            && t.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_');
        if t == "codemode" || snake {
            items.push(new_tool(t, None));
            in_tool = true;
            continue;
        }
        if in_tool {
            // A tool pi prints no `Took` for ends at the agent's next sentence.
            let ends = matches!(items.last(), Some(Item::Tool { name, .. })
                if !matches!(name.as_str(), "bash" | "write" | "edit"))
                && is_prose(t);
            if ends {
                in_tool = false;
            }
        }
        if in_tool {
            if let Some(tool @ Item::Tool { .. }) = items.last_mut() {
                tool_metrics(tool, t);
                if let Item::Tool { output, .. } = tool {
                    output.push(t.to_string());
                }
                continue;
            }
        }
        match items.last_mut() {
            Some(Item::Assistant { text }) => {
                text.push('\n');
                text.push_str(t);
            }
            _ => items.push(Item::Assistant { text: t.to_string() }),
        }
    }
    items
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn borders_and_rules() {
        assert_eq!(strip_borders("│ │ a b │ │  "), "a b");
        assert_eq!(strip_borders("  plain  "), "  plain");
        assert!(is_rule("────────"));
        assert!(is_rule("╭────╮"));
        assert!(is_rule("── ⠏ Working ──────"));
        assert!(!is_rule("- a list item"));
        assert!(is_top_rule("╰──╯"));
        assert!(!is_top_rule("│ ╰──╯ │"));
    }

    #[test]
    fn options() {
        assert_eq!(parse_option(" ❯ 1. Yes"), Some(("1".into(), "Yes".into(), true)));
        assert_eq!(parse_option("   2. No, and tell"), Some(("2".into(), "No, and tell".into(), false)));
        assert_eq!(parse_option("3) Maybe"), Some(("3".into(), "Maybe".into(), false)));
        assert_eq!(parse_option("1.5 million"), None);
        assert_eq!(parse_option("2027. A year"), None);
    }

    #[test]
    fn spinner_vs_turn_end() {
        assert!(is_claude_spinner("· Reticulating… (1m 43s · ↓ 8.0k tokens · thought for 1s)"));
        assert!(!is_claude_turn_end("· Reticulating… (1m 43s)"));
        assert!(is_claude_turn_end("✻ Worked for 38s · done 10:12 AM"));
        assert!(!is_claude_turn_end("* a bullet for you"));
    }

    #[test]
    fn tool_heads() {
        assert_eq!(parse_tool_head("Bash(npm test)"), Some(("Bash".into(), Some("npm test".into()))));
        assert_eq!(
            parse_tool_head("jonggrang - task_add (MCP)(id: \"x\")"),
            Some(("jonggrang - task_add (MCP)".into(), Some("id: \"x\"".into())))
        );
        assert_eq!(parse_tool_head("jonggrang - task_next (MCP)"), Some(("jonggrang - task_next (MCP)".into(), None)));
        assert_eq!(parse_tool_head("Done (3 files)"), None);
        assert_eq!(parse_tool_head("the fix (see above)"), None);
    }

    #[test]
    fn activities() {
        assert!(is_activity("Read 1 file, ran 6 shell commands"));
        assert!(is_activity("Called jonggrang"));
        assert!(is_activity("Calling jonggrang, running 3 shell commands…"));
        assert!(is_activity("Searched for 1 pattern, ran 3 shell commands, did not run 1 other call"));
        assert!(!is_activity("Read the file and then fix the bug"));
        assert!(!is_activity("The store has no way to run it."));
    }

    #[test]
    fn metrics() {
        let mut t = new_tool("Update", None);
        tool_metrics(&mut t, "Updated src/a.ts with 31 additions and 8 removals");
        tool_metrics(&mut t, "Error: Exit code 2");
        let Item::Tool { added, removed, exit_code, .. } = t else { panic!() };
        assert_eq!((added, removed, exit_code), (Some(31), Some(8), Some(2)));
        let mut t = new_tool("Read", None);
        tool_metrics(&mut t, "Read 120 lines");
        let Item::Tool { lines, .. } = t else { panic!() };
        assert_eq!(lines, Some(120));
        let mut t = new_tool("Edit", None);
        tool_metrics(&mut t, "Added 4 lines, removed 1 line");
        let Item::Tool { added, removed, .. } = t else { panic!() };
        assert_eq!((added, removed), (Some(4), Some(1)));
    }

    #[test]
    fn elapsed_suffix() {
        assert_eq!(strip_elapsed("make test (3s)"), "make test");
        assert_eq!(strip_elapsed("sleep 90 (1m 30s)"), "sleep 90");
        assert_eq!(strip_elapsed("echo (a b)"), "echo (a b)");
        assert_eq!(strip_elapsed("ls"), "ls");
    }

    #[test]
    fn sentences() {
        assert_eq!(last_sentence("It failed. Should I retry?"), "Should I retry?");
        assert_eq!(last_sentence("Retry?"), "Retry?");
    }
}
