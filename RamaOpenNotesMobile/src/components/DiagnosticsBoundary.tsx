import { Component, type ErrorInfo, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  recordComponentFailure,
  type DiagnosticComponentCode,
} from "../lib/diagnostics";
import { store } from "../lib/store";
import { themeById } from "../lib/shellTheme";

export interface DiagnosticsBoundaryProps {
  children: ReactNode;
  componentCode?: DiagnosticComponentCode;
  onRetry?: () => void;
}

interface DiagnosticsBoundaryState {
  failed: boolean;
}

export class DiagnosticsBoundary extends Component<DiagnosticsBoundaryProps, DiagnosticsBoundaryState> {
  state: DiagnosticsBoundaryState = { failed: false };

  static getDerivedStateFromError(): DiagnosticsBoundaryState {
    return { failed: true };
  }

  componentDidCatch(_error: Error, errorInfo: ErrorInfo): void {
    let componentStack: unknown;
    try {
      componentStack = errorInfo?.componentStack;
    } catch {
      componentStack = undefined;
    }
    recordComponentFailure(this.props.componentCode, componentStack);
  }

  private retry = (): void => {
    this.setState({ failed: false }, () => this.props.onRetry?.());
  };

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const theme = themeById(store.prefs.themeId, store.prefs.customThemes);
    return (
      <View style={[styles.root, { backgroundColor: theme.colors.window }]}>
        <View style={[styles.card, { backgroundColor: theme.colors.card, borderColor: theme.colors.border }]}>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.colors.text }]}>
            Something went wrong
          </Text>
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.body, { color: theme.colors.muted }]}>
            This view could not be displayed. A sanitized diagnostic was recorded locally.
            No note content was included or sent.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Try again"
            accessibilityHint="Remounts this view without sending any data"
            onPress={this.retry}
            style={({ pressed }) => [styles.button, { backgroundColor: theme.colors.accent }, pressed && styles.buttonPressed]}
          >
            <Text style={[styles.buttonText, { color: theme.mode === "dark" ? theme.colors.window : "#FFFFFF" }]}>Try again</Text>
          </Pressable>
        </View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  card: {
    width: "100%",
    maxWidth: 420,
    padding: 24,
    borderRadius: 16,
    borderWidth: 1,
  },
  title: { fontSize: 20, fontWeight: "700", marginBottom: 12 },
  body: { fontSize: 15, lineHeight: 22 },
  button: {
    marginTop: 24,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
  },
  buttonPressed: { opacity: 0.75 },
  buttonText: { fontSize: 16, fontWeight: "700" },
});
