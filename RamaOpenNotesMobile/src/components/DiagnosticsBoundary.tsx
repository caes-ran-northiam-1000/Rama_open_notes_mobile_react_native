import { Component, type ErrorInfo, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  recordComponentFailure,
  type DiagnosticComponentCode,
} from "../lib/diagnostics";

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
    return (
      <View style={styles.root}>
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.title}>
            Something went wrong
          </Text>
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.body}>
            This view could not be displayed. A sanitized diagnostic was recorded locally.
            No note content was included or sent.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Try again"
            accessibilityHint="Remounts this view without sending any data"
            onPress={this.retry}
            style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
          >
            <Text style={styles.buttonText}>Try again</Text>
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
    backgroundColor: "#0F172A",
  },
  card: {
    width: "100%",
    maxWidth: 420,
    padding: 24,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#334155",
    backgroundColor: "#1E293B",
  },
  title: { color: "#F8FAFC", fontSize: 20, fontWeight: "700", marginBottom: 12 },
  body: { color: "#CBD5E1", fontSize: 15, lineHeight: 22 },
  button: {
    marginTop: 24,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: "#0EA5E9",
  },
  buttonPressed: { opacity: 0.75 },
  buttonText: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
});
