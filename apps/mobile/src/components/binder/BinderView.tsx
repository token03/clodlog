import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import Animated, {
  runOnJS,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { hapticSelect } from '../../ui/haptics';
import { colors, radii } from '../../ui/theme';
import { useOpenCard } from '../card/useOpenCard';
import { BinderCanvas } from './BinderCanvas';
import { measurePage, paginate, pocketFrame, TRACK_SPACE, type BinderCard } from './binderLayout';
import { PocketOverlay } from './PocketOverlay';
import { usePageImages } from './usePageImages';

const TRACK_WIDTH = 56;
/** Finger travel per page turn, in page widths; above 1 keeps the curling edge near the finger */
const TURN_LENGTH_RATIO = 1.6;
const SETTLED_EPSILON = 0.01;
/** Fold tilt when grabbed at the very top or bottom edge; a grab mid-page turns it straight */
const MAX_TILT = 0.24;

/**
 * 3×3 binder pages drawn in Skia. A transparent native paging scroll view
 * sits on top: its offset drives the page curl, and it carries the touch
 * targets for the settled page.
 */
export function BinderView({ cards }: { cards: BinderCard[] }) {
  const [area, setArea] = useState<{ width: number; height: number } | null>(null);
  const [page, setPage] = useState(0);
  const pages = useMemo(() => paginate(cards), [cards]);
  const lastPage = pages.length - 1;
  const openCard = useOpenCard();
  const metrics = useMemo(() => (area ? measurePage(area.width, area.height) : null), [area]);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const position = useSharedValue(0);
  const tilt = useSharedValue(MAX_TILT / 2);
  const pageRef = useRef<ComponentRef<typeof View>>(null);

  const neighbours = useMemo(
    () => [page - 1, page, page + 1].filter((index) => index >= 0 && index <= lastPage),
    [lastPage, page]
  );
  const { images, ready } = usePageImages(pages, neighbours, metrics);

  const turnLength = metrics ? metrics.pageWidth * TURN_LENGTH_RATIO : 1;
  const visiblePage = Math.min(page, lastPage);

  useEffect(() => {
    if (page > lastPage) setPage(lastPage);
  }, [lastPage, page]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ x: visiblePage * turnLength, animated: false });
  }, [scrollRef, turnLength, visiblePage]);

  const settle = useCallback(
    (target: number) => {
      if (target === page) return;
      hapticSelect();
      setPage(target);
    },
    [page]
  );

  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      position.value = e.contentOffset.x / turnLength;
    },
    onMomentumEnd: (e) => {
      runOnJS(settle)(Math.round(e.contentOffset.x / turnLength));
    },
  });

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setArea((prev) => (prev?.width === width && prev.height === height ? prev : { width, height }));
  }, []);

  const aimFold = useCallback(
    (e: GestureResponderEvent) => {
      const rect = pageRef.current?.getBoundingClientRect();
      if (!rect || rect.height === 0) return;
      const grab = Math.min(Math.max((e.nativeEvent.pageY - rect.top) / rect.height, 0), 1);
      tilt.value = withTiming(MAX_TILT * (grab * 2 - 1), { duration: 160 });
    },
    [tilt]
  );

  const overlayStyle = useAnimatedStyle(() => ({
    opacity: Math.abs(position.value - Math.round(position.value)) < SETTLED_EPSILON ? 1 : 0,
  }));

  return (
    <View style={styles.root} onLayout={onLayout}>
      {metrics && metrics.pocketWidth > 0 ? (
        <>
          <View
            ref={pageRef}
            onTouchStart={aimFold}
            style={{ width: metrics.pageWidth, height: metrics.pageHeight }}
          >
            {ready ? (
              <BinderCanvas
                width={metrics.pageWidth}
                height={metrics.pageHeight}
                images={images}
                position={position}
                tilt={tilt}
                lastPage={lastPage}
              />
            ) : null}
            <Animated.ScrollView
              ref={scrollRef}
              horizontal
              snapToInterval={turnLength}
              decelerationRate="fast"
              disableIntervalMomentum
              overScrollMode="never"
              showsHorizontalScrollIndicator={false}
              onScroll={onScroll}
              scrollEventThrottle={16}
              style={StyleSheet.absoluteFill}
              contentContainerStyle={{
                width: lastPage * turnLength + metrics.pageWidth,
                height: metrics.pageHeight,
              }}
            >
              <Animated.View
                style={[
                  styles.pageTargets,
                  { left: visiblePage * turnLength, width: metrics.pageWidth },
                  overlayStyle,
                ]}
              >
                {pages[visiblePage]!.map((card, slot) =>
                  card ? (
                    <PocketOverlay
                      key={card.id}
                      card={card}
                      frame={pocketFrame(slot, metrics)}
                      onOpen={openCard}
                    />
                  ) : null
                )}
              </Animated.View>
            </Animated.ScrollView>
          </View>
          {pages.length > 1 ? <PageTrack position={position} pageCount={pages.length} /> : null}
        </>
      ) : null}
    </View>
  );
}

function PageTrack({ position, pageCount }: { position: SharedValue<number>; pageCount: number }) {
  const thumbWidth = TRACK_WIDTH / pageCount;

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: position.value * thumbWidth }],
  }));

  return (
    <View style={styles.track}>
      <Animated.View style={[styles.thumb, { width: thumbWidth }, thumbStyle]} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageTargets: {
    position: 'absolute',
    top: 0,
    bottom: 0,
  },
  track: {
    width: TRACK_WIDTH,
    height: 3,
    marginTop: TRACK_SPACE - 3,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    overflow: 'hidden',
  },
  thumb: {
    height: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.textSecondary,
  },
});
