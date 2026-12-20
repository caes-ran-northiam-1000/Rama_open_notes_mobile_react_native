# Rama Open Notes Mobile (React Native)

A React Native mobile notes application built with Expo Router, featuring local storage, encryption, wiki links, and cross-platform compatibility.

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [Expo Router Navigation](#expo-router-navigation)
- [Building with EAS](#building-with-eas)
- [Development](#development)
- [Project Structure](#project-structure)
- [Testing](#testing)
- [Architecture](#architecture)

## Overview

Rama Open Notes Mobile is a React Native application built with Expo Router. It provides a local-first notes experience with encryption, attachments, wiki links, and smart folders. The app uses Expo for cross-platform development and supports iOS and Android.

### Key Characteristics

- **Expo Router**: File-based routing system
- **Local Storage**: SQLite database with expo-sqlite
- **Encryption**: AES-256-GCM with crypto-js
- **Cross-platform**: iOS and Android support
- **Expo SDK 58**: Built on latest Expo SDK

## Features

### Note Management

- Create, edit, delete notes
- Nested folder organization
- Tag-based organization
- Note colors and pinning
- Case-insensitive search

### Advanced Features

- Wiki links with `[[note title]]` syntax
- Backlinks to see which notes link to current note
- Related note suggestions
- Note revision history
- Soft delete with Trash

### Security

- Password-locked notes with AES-256-GCM encryption
- Secure storage with expo-secure-store
- Vault passwords never persisted
- Biometric authentication support with expo-local-authentication

### Attachments

- File attachments with expo-document-picker
- Image attachments with expo-image-picker
- Audio attachments with expo-audio
- PDF support with react-native-pdf

### Import/Export

- Document import from various formats
- JSON import/export
- Encrypted `.ron` archive format
- Full backup/restore

### User Interface

- Material Design-inspired UI
- Dark/light theme support
- Custom fonts with expo-font
- Smooth animations with react-native-reanimated
- Gesture handling with react-native-gesture-handler

### Platform Features

- Share intent handling with expo-share-intent
- Background tasks with expo-background-task
- Notifications with expo-notifications
- Screen capture detection with expo-screen-capture
- Navigation bar customization with expo-navigation-bar

## Prerequisites

- **Node.js**: 18 or higher
- **npm**, `yarn`, or `pnpm`: Package manager
- **Expo CLI**: Latest version
- **iOS**: Xcode 15+ (for iOS development)
- **Android**: Android Studio with SDK (for Android development)

## Installation

### Step 1: Clone Repository

```bash
git clone <repository-url>
cd Rama_open_notes_mobile_react_native
cd RamaOpenNotesMobile
```

### Step 2: Install Dependencies

```bash
npm install
# or
yarn install
# or
bun install
```

### Step 3: Start Development Server

```bash
npx expo start
```

## Quick Start

### Development Mode

```bash
npx expo start
```

Press:
- `i` to run on iOS simulator
- `a` to run on Android emulator
- `w` to run in web browser

### Run on Device

```bash
# iOS
npx expo run:ios

# Android
npx expo run:android
```

### Type Check

```bash
npx tsc --noEmit
```

### Lint

```bash
npx expo lint
```

## Expo Router Navigation

### Routing Structure

Routes live in `src/app/` — every file there is a screen. `_layout.tsx` files define navigators.

### Basic Navigation

```typescript
import { Link, router } from 'expo-router';

// Link component
<Link href="/notes/123">Open Note</Link>

// Programmatic navigation
router.push('/notes/123');
router.back();
```

### Using Local Search Params

```typescript
import { useLocalSearchParams } from 'expo-router';

function NoteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // ...
}
```

### Navigation Docs

https://docs.expo.dev/router/introduction.md

## Building with EAS

### EAS Build

Use EAS to build, sign, and submit the app in the cloud:

```bash
npx eas-cli build --platform ios
npx eas-cli build --platform android
```

### EAS Submit

Submit to app stores:

```bash
npx eas-cli submit --platform ios
npx eas-cli submit --platform android
```

### EAS Update

Ship over-the-air updates:

```bash
npx eas-cli update
```

### EAS CLI

Run EAS CLI as `npx eas-cli@latest <command>` (substitute for bare `eas` in docs examples).

### EAS Docs

https://docs.expo.dev/eas/index.md

## Development

### Important Expo Notes

**Expo ships breaking changes every SDK release.** APIs you remember are likely renamed, moved, or removed.

Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json` (currently SDK 58)
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v58.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions

### Commands

```bash
npx expo install <package>      # ALWAYS use instead of npm/yarn/pnpm/bun add
npx expo start                  # start the dev server
npx expo lint                   # lint
npx tsc --noEmit                # typecheck
npx expo-doctor                 # diagnose dependency and config issues
npx expo install --fix          # fix incompatible package versions
```

### LLM Corrections

Fetch https://docs.expo.dev/llms.txt for corrections to common LLM misconceptions about Expo APIs.

### Development Build

After adding a library with native code, the app needs a development build:

```bash
npx expo run:ios    # local iOS build
npx expo run:android # local Android build
```

Or use EAS:

```bash
npx eas-cli build --profile development
```

### Continuous Native Generation

If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). **Never create or edit them by hand** — configure native behavior in `app.json` and config plugins.

### Expo Go Limitations

Expo Go only includes its bundled native modules. After adding a library with native code, use a development build instead of Expo Go.

## Project Structure

```
RamaOpenNotesMobile/
  src/
    app/              # Expo Router routes (every file is a screen)
      _layout.tsx     # Root layout
      index.tsx       # Home screen
      notes/          # Notes routes
      ...             # Other routes
    lib/              # Non-route code (components, hooks, utils)
      *.test.ts       # Test files
  assets/             # Static assets
  plugins/            # Expo config plugins
  scripts/            # Build scripts
  app.json            # Expo configuration
  package.json        # Dependencies
  tsconfig.json       # TypeScript config
```

### Route vs Non-Route Code

- **Routes**: Live in `src/app/` — every file there is a screen
- **Non-route code**: Components, hooks, utils — keep outside `src/app/`

## Testing

### Run Tests

```bash
npm test
# or
node --test src/lib/*.test.ts
```

### Test Files

Test files are located in `src/lib/` with `.test.ts` extension.

## Architecture

### Technology Stack

- **Framework**: React Native 0.88.1
- **Navigation**: Expo Router (file-based routing)
- **Storage**: expo-sqlite (SQLite database)
- **Encryption**: crypto-js (AES-256-GCM)
- **Secure Storage**: expo-secure-store
- **Fonts**: expo-font with Google Fonts
- **Animations**: react-native-reanimated
- **Gestures**: react-native-gesture-handler
- **PDF**: react-native-pdf
- **Audio**: expo-audio

### Data Model

- **Notes**: Stored in SQLite database
- **Folders**: Hierarchical folder structure
- **Tags**: Tag-based organization
- **Revisions**: Note history
- **Trash**: Soft-deleted notes
- **Attachments**: File attachments with generated IDs

### Encryption

- **AES-256-GCM**: Content encryption using crypto-js
- **Secure storage**: Keys stored in expo-secure-store
- **Biometric auth**: Optional with expo-local-authentication

### Navigation

Expo Router provides:
- File-based routing
- Type-safe navigation
- Deep linking support
- Tab navigation
- Stack navigation

## License

[Add license information here]

## Contributing

[Add contributing guidelines here]
