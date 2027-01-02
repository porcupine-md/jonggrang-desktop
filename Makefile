# Prepare and build the app for iOS / Android (and desktop) with one command.
# GNU make on macOS and Linux. The dependency checks live in scripts/mobile-doctor.sh.
# Packages land in app/.nsh/out (nsh's default).

SHELL   := bash
APP     := app
NSH     ?= nsh
DOCTOR  := scripts/mobile-doctor.sh
UNAME_S := $(shell uname -s)

# Extra flags for nsh, e.g. make android NSH_FLAGS=--abi=x86_64
NSH_FLAGS ?=
# iOS packaging target: ios-simulator (ad hoc signed .app, the default) or ios
# (device build: unsigned .app, or a signed .ipa with NSH_FLAGS="--sign … --profile …").
IOS_TARGET ?= ios-simulator

ifeq ($(UNAME_S),Darwin)
DESKTOP_TARGET := macos
else
DESKTOP_TARGET := linux
endif

.DEFAULT_GOAL := help
.PHONY: help doctor check-deps doctor-ios doctor-android setup-ios setup-android \
        ios android run-ios run-android desktop check clean

help: ## List the targets
	@echo "Usage: make <target> [NSH_FLAGS=...] [IOS_TARGET=ios|ios-simulator]"
	@echo
	@grep -E '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | \
	  awk 'BEGIN {FS = ":.*## "} {printf "  %-14s %s\n", $$1, $$2}'

doctor: ## Check everything the iOS and Android builds need (OK/MISSING per item)
	@$(DOCTOR) all

check-deps: doctor ## Alias for doctor

doctor-ios: ## Check only what the iOS build needs
	@$(DOCTOR) ios

doctor-android: ## Check only what the Android build needs
	@$(DOCTOR) android

setup-ios: ## Install the iOS rustup targets (Xcode itself is up to you)
	rustup target add $$($(DOCTOR) --print-targets ios)
	@[ "$(UNAME_S)" = Darwin ] || echo "note: iOS builds still need macOS with Xcode"

setup-android: ## Install the Android rustup targets; prints SDK/NDK hints
	rustup target add $$($(DOCTOR) --print-targets android)
	@echo "The Android SDK, NDK and JDK are not installed by make: run 'make doctor-android' for hints."

ios: doctor-ios ## Package for iOS (IOS_TARGET=ios-simulator|ios), run from app/
	@[ "$(UNAME_S)" = Darwin ] || { echo "make ios: iOS builds need macOS with Xcode"; exit 1; }
	cd $(APP) && $(NSH) package --target $(IOS_TARGET) $(NSH_FLAGS)

android: doctor-android ## Package an Android .apk (debug key), run from app/
	cd $(APP) && $(NSH) package --target android $(NSH_FLAGS)

run-ios: doctor-ios ## Run in the iOS simulator with hot reload
	@[ "$(UNAME_S)" = Darwin ] || { echo "make run-ios: iOS builds need macOS with Xcode"; exit 1; }
	cd $(APP) && $(NSH) run --target ios $(NSH_FLAGS)

run-android: doctor-android ## Run on an Android device/emulator with hot reload
	cd $(APP) && $(NSH) run --target android $(NSH_FLAGS)

desktop: ## Package for this desktop OS (macos or linux)
	cd $(APP) && $(NSH) package --target $(DESKTOP_TARGET) $(NSH_FLAGS)

check: ## nsh check in app/ + cargo test --locked in bridge/
	cd $(APP) && $(NSH) check
	cd bridge && cargo test --locked

clean: ## Remove nsh's package output (app/.nsh/out)
	rm -rf $(APP)/.nsh/out
