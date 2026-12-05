import {
  Circle,
  Group,
  Image,
  LinearGradient,
  Rect,
  RoundedRect,
  rect,
  rrect,
  vec,
  type SkImage,
} from '@shopify/react-native-skia';
import { colors } from '../../ui/theme';
import {
  PAGE_RADIUS,
  POCKET_RADIUS,
  RIM,
  RING_HEIGHTS,
  SPINE_WIDTH,
  pocketFrame,
  type BinderPocket,
  type Frame,
  type PageMetrics,
} from './binderLayout';

const RIM_COLORS = [
  'rgba(255, 255, 255, 0.30)',
  'rgba(255, 255, 255, 0.08)',
  'rgba(255, 255, 255, 0.05)',
  'rgba(255, 255, 255, 0.17)',
];
const RIM_POSITIONS = [0, 0.35, 0.7, 1];
const SHEEN_COLORS = ['rgba(255, 255, 255, 0.06)', 'rgba(255, 255, 255, 0)'];
const SLEEVE_COLORS = [
  'rgba(255, 255, 255, 0.16)',
  'rgba(255, 255, 255, 0.02)',
  'rgba(255, 255, 255, 0)',
  'rgba(255, 255, 255, 0.07)',
];
const SLEEVE_POSITIONS = [0, 0.32, 0.62, 1];
const RING_RADIUS = 4;
const HAIRLINE = 0.6;

interface PageArtProps {
  pockets: BinderPocket[];
  cardImages: ReadonlyMap<string, SkImage>;
  metrics: PageMetrics;
  scale: number;
}

/** A binder sheet drawn in Skia, rendered offscreen into the image the page curl rolls */
export function PageArt({ pockets, cardImages, metrics, scale }: PageArtProps) {
  const { pageWidth: width, pageHeight: height } = metrics;
  const inner = { x: RIM, y: RIM, width: width - RIM * 2, height: height - RIM * 2 };

  return (
    <Group transform={[{ scale }]}>
      <RoundedRect x={0} y={0} width={width} height={height} r={PAGE_RADIUS}>
        <LinearGradient
          start={vec(width * 0.08, 0)}
          end={vec(width * 0.92, height)}
          colors={RIM_COLORS}
          positions={RIM_POSITIONS}
        />
      </RoundedRect>
      <RoundedRect {...inner} r={PAGE_RADIUS - RIM} color={colors.binderPage} />
      <RoundedRect {...inner} r={PAGE_RADIUS - RIM}>
        <LinearGradient start={vec(0, 0)} end={vec(width, height)} colors={SHEEN_COLORS} />
      </RoundedRect>
      {RING_HEIGHTS.map((ratio) => (
        <Group key={ratio}>
          <Circle cx={RIM + SPINE_WIDTH / 2} cy={height * ratio} r={RING_RADIUS} color={colors.bg} />
          <Circle
            cx={RIM + SPINE_WIDTH / 2}
            cy={height * ratio}
            r={RING_RADIUS}
            style="stroke"
            strokeWidth={HAIRLINE}
            color={colors.glassBorder}
          />
        </Group>
      ))}
      {pockets.map((card, slot) => (
        <PocketArt
          key={slot}
          frame={pocketFrame(slot, metrics)}
          filled={card !== null}
          image={card ? (cardImages.get(card.imageUri) ?? null) : null}
        />
      ))}
    </Group>
  );
}

function PocketArt({ frame, filled, image }: { frame: Frame; filled: boolean; image: SkImage | null }) {
  const shape = rrect(rect(frame.x, frame.y, frame.width, frame.height), POCKET_RADIUS, POCKET_RADIUS);

  if (!filled) {
    return (
      <Group>
        <RoundedRect rect={shape} color="rgba(255, 255, 255, 0.03)" />
        <RoundedRect rect={shape} style="stroke" strokeWidth={HAIRLINE} color={colors.hairline} />
      </Group>
    );
  }

  return (
    <Group>
      <Group clip={shape}>
        <Rect {...frame} color="#161B26" />
        {image ? <Image image={image} fit="cover" {...frame} /> : null}
        <Rect {...frame}>
          <LinearGradient
            start={vec(frame.x, frame.y)}
            end={vec(frame.x + frame.width, frame.y + frame.height)}
            colors={SLEEVE_COLORS}
            positions={SLEEVE_POSITIONS}
          />
        </Rect>
      </Group>
      <RoundedRect
        rect={shape}
        style="stroke"
        strokeWidth={HAIRLINE}
        color="rgba(255, 255, 255, 0.22)"
      />
    </Group>
  );
}
