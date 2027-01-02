// Fallback faces for terminal glyphs JetBrains Mono lacks: Claude Code's ⏵⏵,
// ⏺, ⎿, ✻ ✳ ✢, ✔ ✘, ◐ and the braille spinners would draw as tofu boxes. The
// theme's font-mono / font-sans list them after JetBrains Mono, and the
// terminal fits a fallback glyph into its cell. Imported for the side effect
// (an unused value import is elided and the font dropped). OFL: see
// assets/fonts/OFL-NotoSansSymbols.txt.
import "../../../assets/fonts/NotoSansSymbols-Regular.ttf";
import "../../../assets/fonts/NotoSansSymbols2-Regular.ttf";

/** The terminal's font list: JetBrains Mono, then the symbol fallbacks. */
export const TERMINAL_FONT = "JetBrains Mono, Noto Sans Symbols, Noto Sans Symbols 2, monospace";
