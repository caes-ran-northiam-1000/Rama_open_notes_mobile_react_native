import React, { ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import {
  Animated,
  Modal,
  PanResponder,
  Pressable,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
  useWindowDimensions,
} from "react-native";
import { useReduceMotion } from "./Animated";

type BottomSheetProps = {
  visible: boolean;
  onClose: () => void;
  children: ReactNode | ((
    closeSheet: (afterClose?: () => void) => void,
    dragHandlers: ReturnType<typeof PanResponder.create>["panHandlers"]
  ) => ReactNode);
  sheetStyle?: StyleProp<ViewStyle>;
  overlayStyle?: StyleProp<ViewStyle>;
  backdropColor?: string;
  dismissible?: boolean;
  accessibilityLabel?: string;
};

const DRAG_ACTIVATION_DISTANCE = 12;
const DISMISS_PROGRESS = 0.35;
const DISMISS_VELOCITY = 0.4;

export function BottomSheet({
  visible,
  onClose,
  children,
  sheetStyle,
  overlayStyle,
  backdropColor = "rgba(0,0,0,0.48)",
  dismissible = true,
  accessibilityLabel = "Close bottom sheet",
}: BottomSheetProps) {
  const { height: windowHeight } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const [closing, setClosing] = useState(false);
  const [sheetHeight, setSheetHeight] = useState(windowHeight);
  const [translateY] = useState(() => new Animated.Value(windowHeight));

  const animateTo = useCallback(
    (toValue: number, velocity = 0, onFinished?: () => void) => {
      translateY.stopAnimation();
      if (reduceMotion) {
        translateY.setValue(toValue);
        onFinished?.();
        return;
      }
      Animated.spring(translateY, {
        toValue,
        velocity,
        speed: 18,
        bounciness: 5,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) onFinished?.();
      });
    },
    [reduceMotion, translateY]
  );

  const requestClose = useCallback((afterClose?: () => void, velocity = 0, force = false) => {
    if ((!dismissible && !force) || closing) return;
    setClosing(true);
    animateTo(sheetHeight, velocity, () => {
      setClosing(false);
      onClose();
      afterClose?.();
    });
  }, [animateTo, closing, dismissible, onClose, sheetHeight]);
  const closeSheet = useCallback(
    (afterClose?: () => void) => requestClose(afterClose, 0, true),
    [requestClose]
  );

  useEffect(() => {
    if (visible) {
      translateY.setValue(windowHeight);
      animateTo(0);
    }
  }, [animateTo, translateY, visible, windowHeight]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponderCapture: (_, gesture) =>
          dismissible &&
          gesture.dy > DRAG_ACTIVATION_DISTANCE &&
          gesture.dy > Math.abs(gesture.dx) * 1.5,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => translateY.stopAnimation(),
        onPanResponderMove: (_, gesture) => {
          translateY.setValue(Math.min(sheetHeight, Math.max(0, gesture.dy)));
        },
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dy > sheetHeight * DISMISS_PROGRESS || gesture.vy > DISMISS_VELOCITY) {
            requestClose(undefined, gesture.vy);
          } else {
            animateTo(0, gesture.vy);
          }
        },
        onPanResponderTerminate: () => animateTo(0),
      }),
    [animateTo, dismissible, requestClose, sheetHeight, translateY]
  );

  const handleLayout = useCallback((event: { nativeEvent: { layout: { height: number } } }) => {
    const nextHeight = Math.max(1, event.nativeEvent.layout.height);
    setSheetHeight((currentHeight) => (Math.abs(currentHeight - nextHeight) < 1 ? currentHeight : nextHeight));
  }, []);

  const backdropOpacity = translateY.interpolate({
    inputRange: [0, sheetHeight],
    outputRange: [0.48, 0],
    extrapolate: "clamp",
  });

  return (
    <Modal
      accessibilityViewIsModal
      visible={visible || closing}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => requestClose()}
    >
      <View style={[styles.overlay, overlayStyle]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          disabled={!dismissible || closing}
          onPress={() => requestClose()}
          style={StyleSheet.absoluteFill}
        >
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: backdropColor, opacity: backdropOpacity }]}
          />
        </Pressable>
        <Animated.View
          {...panResponder.panHandlers}
          accessibilityViewIsModal
          onLayout={handleLayout}
          pointerEvents={closing ? "none" : "auto"}
          style={[sheetStyle, { transform: [{ translateY }] }]}
        >
          {typeof children === "function" ? children(closeSheet, panResponder.panHandlers) : children}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
});
