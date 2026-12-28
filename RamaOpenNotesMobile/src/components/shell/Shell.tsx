import React, { useState, useEffect } from "react";
import { PanResponder, View, Text, Pressable, Animated, StyleSheet, useWindowDimensions, BackHandler, Image } from "react-native";
import { PillScrollView as ScrollView } from "../PillScroll";
import { Ionicons } from "@expo/vector-icons";
import { useTheme, useHeaderInset } from "../../lib/hooks";
import { FadeIn, PressableScale, useReduceMotion } from "../Animated";
import { EdgeFadeOverlay } from "../EdgeFade";

const TITLEBAR_CONTENT_HEIGHT = 39;
const MAX_EXTENSION_HEIGHT = 104;

/** Rama-shell chrome for mobile: fixed top bar, full-screen drawer page, content. */
export function Shell({
  title, drawer, children, right, headerExtension, extensionExpanded = false, extensionHeight = 52, closeSignal = 0,
}: {
  title: string;
  drawer?: React.ReactNode;
  right?: React.ReactNode;
  headerExtension?: React.ReactNode;
  extensionExpanded?: boolean;
  extensionHeight?: number;
  children: React.ReactNode;
  closeSignal?: number;
}) {
  const t = useTheme();
  const topInset = useHeaderInset();
  const titleRowHeight = topInset + TITLEBAR_CONTENT_HEIGHT;
  const { width } = useWindowDimensions();
  const [open, setOpen] = React.useState(false);
  const [drawerMounted, setDrawerMounted] = React.useState(false);
  const [slide] = useState(() => new Animated.Value(0));
  const [extensionProgress] = useState(() => new Animated.Value(0));
  const drawerPage = !!drawer;
  const drawerWidth = Math.min(width * 0.82, 300);
  const reduceMotion = useReduceMotion();
  const safeExtensionHeight = Math.max(0, Math.min(extensionHeight, MAX_EXTENSION_HEIGHT));
  const topBarHeight = extensionProgress.interpolate({
    inputRange: [0, MAX_EXTENSION_HEIGHT],
    outputRange: [titleRowHeight, titleRowHeight + MAX_EXTENSION_HEIGHT],
  });
  const extensionOpacity = extensionProgress.interpolate({
    inputRange: [0, 12, MAX_EXTENSION_HEIGHT],
    outputRange: [0, 1, 1],
  });

  useEffect(() => {
    extensionProgress.stopAnimation();
    const target = extensionExpanded ? safeExtensionHeight : 0;
    if (reduceMotion) {
      extensionProgress.setValue(target);
      return;
    }
    Animated.timing(extensionProgress, {
      toValue: target,
      duration: 200,
      useNativeDriver: false,
    }).start();
  }, [extensionExpanded, extensionProgress, reduceMotion, safeExtensionHeight]);

  const toggle = (v: boolean) => {
    setOpen(v);
    slide.stopAnimation();
    if (v) setDrawerMounted(true);
    if (reduceMotion) {
      slide.setValue(v ? 1 : 0);
      if (!v) setDrawerMounted(false);
      return;
    }
    Animated.spring(slide, {
      toValue: v ? 1 : 0,
      speed: v ? 18 : 22,
      bounciness: v ? 5 : 0,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !v) setDrawerMounted(false);
    });
  };

  useEffect(() => {
    if (!reduceMotion) return;
    if (open) {
      slide.stopAnimation();
      slide.setValue(1);
    } else {
      slide.stopAnimation(() => {
        slide.setValue(0);
        setDrawerMounted(false);
      });
    }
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
          const p = open ? 1 + g.dx / drawerWidth : g.dx / drawerWidth;
          slide.setValue(Math.min(1, Math.max(0, p)));
        },
        onPanResponderRelease: (_, g) => {
          const p = open ? 1 + g.dx / drawerWidth : g.dx / drawerWidth;
          const flick = g.vx > 0.4 ? 1 : g.vx < -0.4 ? 0 : null;
          const target = flick ?? (p > 0.35 ? 1 : 0);
          const v = target === 1;
          setOpen(v);
          if (v) setDrawerMounted(true);
          if (reduceMotion) {
            slide.setValue(v ? 1 : 0);
            if (!v) setDrawerMounted(false);
            return;
          }
          Animated.spring(slide, {
            toValue: v ? 1 : 0,
            velocity: g.vx / drawerWidth,
            speed: 18,
            bounciness: 5,
            useNativeDriver: true,
          }).start(({ finished }) => {
            if (finished && !v) setDrawerMounted(false);
          });
        },
      }),
    [open, drawerWidth, reduceMotion, slide]
  );
  const backdropOpacity = slide.interpolate({ inputRange: [0, 1], outputRange: [0, 0.48] });
  const panelTranslateX = slide.interpolate({ inputRange: [0, 1], outputRange: [-drawerWidth, 0] });

  return (
    <View style={[styles.root, { backgroundColor: t.bg }]}>
      <Animated.View
        style={[styles.topBarClip, { height: topBarHeight }]}
        pointerEvents={drawerMounted ? "none" : "box-none"}
      >
        <View
          style={[
            styles.titlebar,
            {
              height: titleRowHeight,
              paddingTop: topInset,
              backgroundColor: t.bg,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open menu"
            accessibilityState={{ expanded: open }}
            onPress={() => toggle(true)}
            hitSlop={12}
            style={({ pressed }) => [
              styles.floatingButton,
              { backgroundColor: pressed ? "#E9D5FF" : "#F3E8FF", transform: [{ scale: pressed ? 0.95 : 1 }] },
            ]}
          >
            <Image source={require("../../../assets/drawer-icon.png")} style={styles.drawerIcon} />
          </Pressable>
          <Text accessibilityRole="header" style={[styles.tbTitle, { color: t.text }]} numberOfLines={1}>{title}</Text>
          {right}
        </View>
        <Animated.View
          accessibilityElementsHidden={!extensionExpanded}
          importantForAccessibility={extensionExpanded ? "auto" : "no-hide-descendants"}
          pointerEvents={extensionExpanded ? "auto" : "none"}
          style={{
            height: extensionProgress,
            opacity: extensionOpacity,
            overflow: "hidden",
            transform: [{ translateY: extensionProgress.interpolate({ inputRange: [0, MAX_EXTENSION_HEIGHT], outputRange: [-6, 0] }) }],
          }}
        >
          {headerExtension}
        </Animated.View>
      </Animated.View>

      <View
        accessibilityElementsHidden={drawerMounted}
        importantForAccessibility={drawerMounted ? "no-hide-descendants" : "auto"}
        pointerEvents={drawerMounted ? "none" : "auto"}
        style={{ flex: 1 }}
      >
        <View style={{ flex: 1 }}>{children}</View>
        {drawerPage && !drawerMounted && (
          <View {...pan.panHandlers} style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 24, zIndex: 6 }} />
        )}
      </View>

      {drawerMounted && drawerPage && (
        <Animated.View pointerEvents="box-none" style={[styles.backdrop, { opacity: backdropOpacity }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close menu" onPress={() => toggle(false)} style={StyleSheet.absoluteFill} />
        </Animated.View>
      )}

      {drawerMounted && drawerPage && (
        <Animated.View
          {...pan.panHandlers}
          accessibilityViewIsModal
          style={[
            styles.drawerPage,
            {
              width: drawerWidth,
              backgroundColor: t.bg,
              opacity: slide,
              borderColor: t.border,
              transform: [{ translateX: panelTranslateX }],
            },
          ]}
        >
          <View style={[styles.brandHeader, { paddingTop: topInset + 8 }]}>
            <Image source={require("../../../assets/icon.png")} style={styles.brandIcon} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text accessibilityRole="header" style={{ color: t.text, fontSize: 17, fontWeight: "700", flexShrink: 1 }}>Rama Open Notes</Text>
              <Text style={{ color: t.sub, fontSize: 12, marginTop: 3, flexShrink: 1 }}>Your notes, your space</Text>
            </View>
          </View>
          <View style={{ flex: 1, minHeight: 0 }}>
            <ScrollView
              style={{ flex: 1, minHeight: 0 }}
              contentContainerStyle={{ paddingTop: 8, paddingBottom: 16 }}
              showsVerticalScrollIndicator={false}
            >
              {drawer}
            </ScrollView>
            <EdgeFadeOverlay edges={["top", "bottom"]} />
          </View>
        </Animated.View>
      )}
    </View>
  );
}

export function DrawerSection({ title, children, staggerIndex = 0 }: { title: string; children: React.ReactNode; staggerIndex?: number }) {
  const t = useTheme();
  return (
    <FadeIn delay={staggerIndex * 36} duration={220} distance={7} style={styles.drawerSection}>
      {!!title && (
        <Text accessibilityRole="header" style={{ color: t.sub, fontSize: 10, fontWeight: "700", letterSpacing: 1.2, paddingHorizontal: 20, marginBottom: 6 }}>
          {title}
        </Text>
      )}
      {children}
    </FadeIn>
  );
}

export function DrawerItem({ icon, label, active, onPress, danger, onLongPress, longPressLabel, iconColor }: {
  icon: string; label: string; active?: boolean; onPress: () => void; danger?: boolean; onLongPress?: () => void; longPressLabel?: string; iconColor?: string;
}) {
  const t = useTheme();
  const itemColor = danger ? t.danger : active ? t.accent : iconColor ?? t.sub;
  return (
    <View style={styles.drawerItem}>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: !!active }}
        onPress={onPress}
        onLongPress={onLongPress}
        delayLongPress={350}
        style={[
          styles.drawerItemMain,
          { backgroundColor: active ? t.accent + "18" : "transparent", borderColor: active ? t.accent + "38" : "transparent" },
        ]}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, flex: 1, minWidth: 0 }}>
          <View style={[styles.drawerIconBox, { backgroundColor: active ? t.accent + "20" : t.sidebar }]}>
            <Ionicons name={icon as any} size={18} color={itemColor} />
          </View>
          <Text style={{ color: danger ? t.danger : t.text, fontSize: 14, fontWeight: active ? "700" : "500", flex: 1, minWidth: 0, flexShrink: 1 }} numberOfLines={1}>
            {label}
          </Text>
          {active && <View style={[styles.activeMark, { backgroundColor: t.accent }]} />}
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
  topBarClip: { overflow: "hidden", zIndex: 10 },
  titlebar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
  },
  floatingButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    marginLeft: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  squircleButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  tbBtn: { padding: 5 },
  drawerIcon: { width: 20, height: 20 },
  tbTitle: { flex: 1, fontSize: 16, fontWeight: "600" },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "#000000", zIndex: 15, elevation: 15 },
  drawerPage: {
    position: "absolute", top: 0, left: 0, bottom: 0, maxWidth: "100%", maxHeight: "100%", zIndex: 20, elevation: 20,
    borderTopRightRadius: 28, borderBottomRightRadius: 28, borderRightWidth: StyleSheet.hairlineWidth,
    shadowColor: "#000000", shadowOffset: { width: 8, height: 0 }, shadowOpacity: 0.18, shadowRadius: 24,
  },
  brandHeader: {
    marginHorizontal: 12, marginBottom: 8, paddingHorizontal: 14, paddingBottom: 14, flexDirection: "row", alignItems: "center", gap: 12,
  },
  brandIcon: { width: 42, height: 42, borderRadius: 13, flexShrink: 0 },
  drawerSection: { marginBottom: 14 },
  drawerItem: { flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0, paddingVertical: 2, paddingHorizontal: 8, borderRadius: 14, marginHorizontal: 8 },
  drawerItemMain: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", minHeight: 48, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 14, borderWidth: 1 },
  drawerIconBox: { width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: 11 },
  activeMark: { width: 7, height: 7, borderRadius: 4, marginHorizontal: 5 },
  drawerMore: { padding: 8, borderRadius: 12 },
});
