import React, { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Pressable } from "react-native";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Tracks the system reduce-motion setting, including changes while mounted. */
export function useReduceMotion(): boolean {
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => { if (active) setReduceMotion(enabled); })
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      if (active && typeof enabled === "boolean") setReduceMotion(enabled);
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return reduceMotion;
}

/** Pressable with a subtle scale-down/up spring on touch. */
export function PressableScale({ children, style, onPress, onLongPress, hitSlop, delayLongPress, disabled, accessibilityState, ...rest }: any) {
  const [scale] = useState(() => new Animated.Value(1));
  const reduceMotion = useReduceMotion();
  useEffect(() => {
    if (reduceMotion) {
      scale.stopAnimation();
      scale.setValue(1);
    }
  }, [reduceMotion, scale]);
  const spring = (to: number) => {
    if (reduceMotion) {
      scale.stopAnimation();
      scale.setValue(1);
      return;
    }
    Animated.spring(scale, { toValue: to, speed: 60, bounciness: 6, useNativeDriver: true }).start();
  };
  return (
    <AnimatedPressable
      onPress={onPress}
      onLongPress={onLongPress}
      hitSlop={hitSlop}
      delayLongPress={delayLongPress}
      disabled={disabled}
      onPressIn={() => !disabled && spring(0.96)}
      onPressOut={() => spring(1)}
      style={[style, { transform: [{ scale }] }]}
      {...rest}
      accessibilityState={{ ...accessibilityState, disabled: !!disabled }}
    >
      {children}
    </AnimatedPressable>
  );
}

/** Fade + slight rise on mount. */
export function FadeIn({ children, delay = 0, distance = 10, duration = 280, style }: any) {
  const [v] = useState(() => new Animated.Value(0));
  const reduceMotion = useReduceMotion();
  useEffect(() => {
    v.stopAnimation();
    if (reduceMotion) {
      v.setValue(1);
      return;
    }
    v.setValue(0);
    Animated.timing(v, { toValue: 1, duration, delay, useNativeDriver: true }).start();
  }, [delay, distance, duration, reduceMotion, v]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: reduceMotion ? 1 : v,
          transform: reduceMotion ? [] : [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** Scale + fade pop-in for popups/menus. */
export function PopIn({ children, style, from = 0.92 }: any) {
  const [v] = useState(() => new Animated.Value(0));
  const reduceMotion = useReduceMotion();
  useEffect(() => {
    v.stopAnimation();
    if (reduceMotion) {
      v.setValue(1);
      return;
    }
    v.setValue(0);
    Animated.spring(v, { toValue: 1, speed: 18, bounciness: 8, useNativeDriver: true }).start();
  }, [from, reduceMotion, v]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: reduceMotion ? 1 : v,
          transform: reduceMotion ? [] : [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [from, 1] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
