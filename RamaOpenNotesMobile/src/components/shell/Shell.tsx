import React, { useState, useEffect } from "react";
import { PanResponder, View, Text, Pressable, Animated, StyleSheet, useWindowDimensions, ScrollView, BackHandler } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme, useHeaderInset } from "../../lib/hooks";
import { PressableScale, useReduceMotion } from "../Animated";
import { EdgeFadeOverlay } from "../EdgeFade";

const TITLEBAR_EXTRA = 46; // buttons (~36) + bottom padding (10) below the status-bar inset

/** Rama-shell chrome for mobile: floating title-bar icons, full-screen drawer page, content. */
export function Shell({
  title, drawer, drawerFooter, children, right, closeSignal = 0,
}: {
  title: string;
  drawer?: React.ReactNode;
  drawerFooter?: React.ReactNode;
  right?: React.ReactNode;
  children: React.ReactNode;
  closeSignal?: number;
}) {
  const t = useTheme();
  const topInset = useHeaderInset();
  const titlebarH = topInset + TITLEBAR_EXTRA;
  const { width } = useWindowDimensions();
  const [open, setOpen] = React.useState(false);
  const [slide] = useState(() => new Animated.Value(0));
  const drawerPage = !!drawer;
  const [drag] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }));
  const reduceMotion = useReduceMotion();

  const toggle = (v: boolean) => {
    setOpen(v);
    slide.stopAnimation();
    if (reduceMotion) {
      slide.setValue(v ? 1 : 0);
      return;
    }
    Animated.timing(slide, { toValue: v ? 1 : 0, duration: 143, useNativeDriver: true }).start();
  };

  useEffect(() => {
    if (!reduceMotion) return;
    slide.stopAnimation();
    slide.setValue(open ? 1 : 0);
  }, [open, reduceMotion, slide]);

  // parent can request drawer close (e.g. after picking a folder)
  useEffect(() => {
    if (closeSignal > 0) {
      const id = setTimeout(() => toggle(false), 0);
      return () => clearTimeout(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closeSignal]);

  // hardware/gesture back closes the drawer page first
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { toggle(false); return true; });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reduceMotion]);

  // edge-swipe opens the drawer page; swipe left on the page closes it
  const pan = React.useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderMove: (_, g) => {
          if (!open && g.dx > 0) drag.setValue({ x: Math.min(g.dx - width, 0), y: 0 });
          if (open && g.dx < 0) drag.setValue({ x: Math.max(g.dx, -width), y: 0 });
        },
        onPanResponderRelease: (_, g) => {
          drag.setValue({ x: 0, y: 0 });
          if (!open && g.dx > width * 0.25) toggle(true);
          if (open && g.dx < -width * 0.2) toggle(false);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, drag, width, reduceMotion]
  );

  return (
    <View style={[styles.root, { backgroundColor: t.bg }]}>
      {/* content — inset below the floating title bar */}
      <View style={{ flex: 1, paddingTop: titlebarH }}>
        {!(open && drawerPage) && (
          <>
            <View style={{ flex: 1 }}>{children}</View>
            {drawerPage && (
              <View {...pan.panHandlers} style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 24, zIndex: 6 }} />
            )}
          </>
        )}
      </View>

      {/* floating title bar — transparent, icons overlay the page; hidden while drawer page is open */}
      {!open && (
      <View style={[styles.titlebar, { paddingTop: topInset }]} pointerEvents="box-none">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open menu"
          accessibilityState={{ expanded: open }}
          onPress={() => toggle(true)}
          hitSlop={8}
          style={styles.tbBtn}
        >
          <Ionicons name="menu" size={20} color={t.text} />
        </Pressable>
        <Text accessibilityRole="header" style={[styles.tbTitle, { color: t.text }]} numberOfLines={1}>{title}</Text>
        {right}
      </View>
      )}

      {/* drawer — independent full-screen page */}
      {open && drawerPage && (
        <Animated.View
          {...pan.panHandlers}
          accessibilityViewIsModal
          style={[
            styles.drawerPage,
            {
              backgroundColor: t.bg,
              opacity: slide,
              transform: [
                { translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) },
                { translateX: drag.x },
              ],
            },
          ]}
        >
          <View style={{ paddingTop: topInset + 6, paddingHorizontal: 16, paddingBottom: 8, flexDirection: "row", alignItems: "center" }}>
            <Text accessibilityRole="header" style={{ fontSize: 16, fontWeight: "700", color: t.text, flex: 1 }}>Menu</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close menu"
              accessibilityHint="Closes the navigation menu"
              onPress={() => toggle(false)}
              hitSlop={8}
              style={styles.tbBtn}
            >
              <Ionicons name="close" size={20} color={t.text} />
            </Pressable>
          </View>
          <View style={{ flex: 1 }}>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
              {drawer}
            </ScrollView>
            {drawerFooter && <View style={{ paddingBottom: 12 }}>{drawerFooter}</View>}
            <EdgeFadeOverlay edges={["top", "bottom", "left"]} />
          </View>
        </Animated.View>
      )}
    </View>
  );
}

export function DrawerSection({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ marginBottom: 12 }}>
      <Text accessibilityRole={title ? "header" : undefined} style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, paddingHorizontal: 16, marginBottom: 4 }}>
        {title}
      </Text>
      {children}
    </View>
  );
}

export function DrawerItem({ icon, label, active, onPress, danger, onLongPress, longPressLabel, iconColor }: {
  icon: string; label: string; active?: boolean; onPress: () => void; danger?: boolean; onLongPress?: () => void; longPressLabel?: string; iconColor?: string;
}) {
  const t = useTheme();
  return (
    <View style={styles.drawerItem}>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: !!active }}
        onPress={onPress}
        onLongPress={onLongPress}
        delayLongPress={350}
        style={styles.drawerItemMain}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, flex: 1 }}>
          <Ionicons name={icon as any} size={18} color={danger ? t.danger : iconColor ?? t.sub} />
          <Text style={{ color: danger ? t.danger : t.text, fontSize: 15, flex: 1 }} numberOfLines={1}>
            {label}
          </Text>
        </View>
      </PressableScale>
      {onLongPress && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={longPressLabel ?? `Options for ${label}`}
          accessibilityHint="Shows additional actions"
          onPress={onLongPress}
          hitSlop={8}
          style={styles.drawerMore}
        >
          <Ionicons name="ellipsis-horizontal" size={18} color={t.sub} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  titlebar: {
    position: "absolute", top: 0, left: 0, right: 0,
    flexDirection: "row", alignItems: "center", paddingHorizontal: 8,
    paddingTop: 0, paddingBottom: 10, zIndex: 10,
  },
  tbBtn: { padding: 8 },
  tbTitle: { flex: 1, fontSize: 16, fontWeight: "600", marginLeft: 6 },
  drawerPage: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 20 },
  drawerItem: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 8, marginHorizontal: 8 },
  drawerItemMain: { flex: 1, flexDirection: "row", alignItems: "center", paddingVertical: 6, paddingHorizontal: 8, borderRadius: 8 },
  drawerMore: { padding: 8, borderRadius: 8 },
});
