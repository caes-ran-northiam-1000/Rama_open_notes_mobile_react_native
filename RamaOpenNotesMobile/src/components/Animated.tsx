import React, { useEffect, useState } from "react";
import { Animated, Pressable } from "react-native";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Pressable with a subtle scale-down/up spring on touch. */
export function PressableScale({ children, style, onPress, onLongPress, hitSlop, delayLongPress, disabled, ...rest }: any) {
  const [scale] = useState(() => new Animated.Value(1));
  const spring = (to: number) =>
    Animated.spring(scale, { toValue: to, speed: 60, bounciness: 6, useNativeDriver: true }).start();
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
    >
      {children}
    </AnimatedPressable>
  );
}

/** Fade + slight rise on mount. */
export function FadeIn({ children, delay = 0, distance = 10, duration = 280, style }: any) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration, delay, useNativeDriver: true }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: v,
          transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }],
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
  useEffect(() => {
    Animated.spring(v, { toValue: 1, speed: 18, bounciness: 8, useNativeDriver: true }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: v,
          transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [from, 1] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
