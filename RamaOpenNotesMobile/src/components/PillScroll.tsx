import React, { forwardRef, useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  FlatList as NativeFlatList,
  ScrollView as NativeScrollView,
  StyleSheet,
  View,
  type FlatListProps,
  type ScrollViewProps,
} from "react-native";
import { pillScrollbarGeometry } from "../lib/scrollbarGeometry";

type ScrollCallbacks = Pick<
  ScrollViewProps,
  | "onContentSizeChange"
  | "onLayout"
  | "onMomentumScrollBegin"
  | "onMomentumScrollEnd"
  | "onScroll"
  | "onScrollBeginDrag"
  | "onScrollEndDrag"
>;

const PILL_COLOR = "#8E8E93";

function usePillScrollbar(horizontal: boolean, callbacks: ScrollCallbacks) {
  const [dimensions, setDimensions] = useState({ content: 0, viewport: 0 });
  const [offset] = useState(() => new Animated.Value(0));
  const [opacity] = useState(() => new Animated.Value(0));
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const visible = useRef(false);
  const callbackOnContentSizeChange = callbacks.onContentSizeChange;
  const callbackOnLayout = callbacks.onLayout;
  const callbackOnMomentumScrollBegin = callbacks.onMomentumScrollBegin;
  const callbackOnMomentumScrollEnd = callbacks.onMomentumScrollEnd;
  const callbackOnScroll = callbacks.onScroll;
  const callbackOnScrollBeginDrag = callbacks.onScrollBeginDrag;
  const callbackOnScrollEndDrag = callbacks.onScrollEndDrag;

  const hideSoon = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      visible.current = false;
      Animated.timing(opacity, { toValue: 0, duration: 220, useNativeDriver: true }).start();
    }, 700);
  }, [opacity]);

  const reveal = useCallback(() => {
    if (!visible.current) {
      opacity.stopAnimation();
      opacity.setValue(0.8);
      visible.current = true;
    }
    hideSoon();
  }, [hideSoon, opacity]);

  useEffect(() => () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    opacity.stopAnimation();
  }, [opacity]);

  const onScroll = useCallback<NonNullable<ScrollCallbacks["onScroll"]>>((event) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const content = horizontal ? contentSize.width : contentSize.height;
    const viewport = horizontal ? layoutMeasurement.width : layoutMeasurement.height;
    const currentOffset = horizontal ? contentOffset.x : contentOffset.y;
    setDimensions((current) => (
      current.content === content && current.viewport === viewport
        ? current
        : { content, viewport }
    ));
    offset.setValue(currentOffset);
    reveal();
    callbackOnScroll?.(event);
  }, [callbackOnScroll, horizontal, offset, reveal]);

  const onLayout = useCallback<NonNullable<ScrollCallbacks["onLayout"]>>((event) => {
    const { width, height } = event.nativeEvent.layout;
    const viewport = horizontal ? width : height;
    setDimensions((current) => current.viewport === viewport ? current : { ...current, viewport });
    callbackOnLayout?.(event);
  }, [callbackOnLayout, horizontal]);

  const onContentSizeChange = useCallback<NonNullable<ScrollCallbacks["onContentSizeChange"]>>((width, height) => {
    const content = horizontal ? width : height;
    setDimensions((current) => current.content === content ? current : { ...current, content });
    callbackOnContentSizeChange?.(width, height);
  }, [callbackOnContentSizeChange, horizontal]);

  const onScrollBeginDrag = useCallback<NonNullable<ScrollCallbacks["onScrollBeginDrag"]>>((event) => {
    reveal();
    callbackOnScrollBeginDrag?.(event);
  }, [callbackOnScrollBeginDrag, reveal]);

  const onMomentumScrollBegin = useCallback<NonNullable<ScrollCallbacks["onMomentumScrollBegin"]>>((event) => {
    reveal();
    callbackOnMomentumScrollBegin?.(event);
  }, [callbackOnMomentumScrollBegin, reveal]);

  const onScrollEndDrag = useCallback<NonNullable<ScrollCallbacks["onScrollEndDrag"]>>((event) => {
    callbackOnScrollEndDrag?.(event);
    hideSoon();
  }, [callbackOnScrollEndDrag, hideSoon]);

  const onMomentumScrollEnd = useCallback<NonNullable<ScrollCallbacks["onMomentumScrollEnd"]>>((event) => {
    callbackOnMomentumScrollEnd?.(event);
    hideSoon();
  }, [callbackOnMomentumScrollEnd, hideSoon]);

  const geometry = pillScrollbarGeometry(dimensions.viewport, dimensions.content);
  const indicator = geometry ? (
    <Animated.View
      pointerEvents="none"
      style={[
        horizontal ? styles.horizontalThumb : styles.verticalThumb,
        {
          backgroundColor: PILL_COLOR,
          opacity,
          width: horizontal ? geometry.thumbLength : 4,
          height: horizontal ? 4 : geometry.thumbLength,
          transform: horizontal
            ? [{ translateX: offset.interpolate({ inputRange: [0, geometry.maxOffset], outputRange: [0, geometry.travel], extrapolate: "clamp" }) }]
            : [{ translateY: offset.interpolate({ inputRange: [0, geometry.maxOffset], outputRange: [0, geometry.travel], extrapolate: "clamp" }) }],
        },
      ]}
    />
  ) : null;

  return { indicator, onContentSizeChange, onLayout, onMomentumScrollBegin, onMomentumScrollEnd, onScroll, onScrollBeginDrag, onScrollEndDrag };
}

export const PillScrollView = forwardRef<React.ComponentRef<typeof NativeScrollView>, ScrollViewProps>(function PillScrollView(props, ref) {
  const {
    children,
    horizontal = false,
    onContentSizeChange,
    onLayout,
    onMomentumScrollBegin,
    onMomentumScrollEnd,
    onScroll,
    onScrollBeginDrag,
    onScrollEndDrag,
    scrollEventThrottle,
    style,
    ...scrollProps
  } = props;
  const scrollbar = usePillScrollbar(horizontal, {
    onContentSizeChange,
    onLayout,
    onMomentumScrollBegin,
    onMomentumScrollEnd,
    onScroll,
    onScrollBeginDrag,
    onScrollEndDrag,
  });
  const { indicator, ...scrollEvents } = scrollbar;

  return (
    <View style={[horizontal ? styles.horizontalFrame : styles.verticalFrame, style, styles.frame]}>
      <NativeScrollView
        {...scrollProps}
        ref={ref}
        horizontal={horizontal}
        style={horizontal ? styles.horizontalScroll : styles.verticalScroll}
        scrollEventThrottle={scrollEventThrottle ?? 16}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        {...scrollEvents}
      >
        {children}
      </NativeScrollView>
      {indicator}
    </View>
  );
});

export function PillFlatList<ItemT>(props: FlatListProps<ItemT>) {
  const {
    horizontal = false,
    onContentSizeChange,
    onLayout,
    onMomentumScrollBegin,
    onMomentumScrollEnd,
    onScroll,
    onScrollBeginDrag,
    onScrollEndDrag,
    scrollEventThrottle,
    style,
    ...listProps
  } = props;
  const scrollbar = usePillScrollbar(horizontal, {
    onContentSizeChange,
    onLayout,
    onMomentumScrollBegin,
    onMomentumScrollEnd,
    onScroll,
    onScrollBeginDrag,
    onScrollEndDrag,
  });
  const { indicator, ...scrollEvents } = scrollbar;

  return (
    <View style={[horizontal ? styles.horizontalFrame : styles.verticalFrame, style, styles.frame]}>
      <NativeFlatList
        {...listProps}
        horizontal={horizontal}
        style={horizontal ? styles.horizontalScroll : styles.verticalScroll}
        scrollEventThrottle={scrollEventThrottle ?? 16}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        {...scrollEvents}
      />
      {indicator}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { position: "relative" },
  verticalFrame: { flex: 1 },
  horizontalFrame: { flexGrow: 0, flexShrink: 0 },
  verticalScroll: { flex: 1 },
  horizontalScroll: { alignSelf: "stretch" },
  verticalThumb: { position: "absolute", top: 3, right: 2, borderRadius: 999, zIndex: 1 },
  horizontalThumb: { position: "absolute", left: 2, bottom: 2, borderRadius: 999, zIndex: 1 },
});
