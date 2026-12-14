import React, { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path, Polygon, Rect, Text as SvgText } from 'react-native-svg';
import * as Haptics from '../utils/haptics';
import { Text } from './AppText';
import { PressableScale } from './PressableScale';
import { BRAND } from '../constants/brand';
import { useTenantTheme } from '../constants/ThemeContext';
import { axisTicks, fromPercent, type DayPoint, type Scale } from '../utils/trajectory';

export interface TrajectoryMetric {
  /** Full question text */
  id: string;
  /** Short name shown on the pill */
  label: string;
  scale: Scale;
  week: DayPoint[];
}

interface TrajectoryChartProps {
  metrics: TrajectoryMetric[];
  /** Weekday abbreviations, Sunday first */
  weekdays: string[];
  /** Axis words used when several metrics share the plot: low, middle, high */
  levels: string[];
  /** Marks the study's event day when it falls inside the shown week */
  eventDate: Date | null;
  eventLabel: string;
}

const HEIGHT = 190;
const PAD_X = 16;
/** Room for the axis labels left of the plot */
const AXIS_W = 40;
const TOP = 18;
const BASE = 150;

// Colour is never the only cue: every series also gets its own dash pattern and
// marker shape (WCAG 1.4.1 Use of Color).
const SERIES_DASH = [undefined, '9 4', '2 5', '10 3 2 3', '5 3'];
const SERIES_MARKERS = ['circle', 'square', 'diamond', 'triangle'] as const;
// Chart palette order: warm first, near-black last
const COLOR_ORDER = [2, 1, 3, 4, 0];

function Marker({ index, cx, cy, color }: { index: number; cx: number; cy: number; color: string }) {
  const r = 4.2;
  const shape = SERIES_MARKERS[index % SERIES_MARKERS.length];
  if (shape === 'square') {
    return <Rect x={cx - r} y={cy - r} width={r * 2} height={r * 2} rx={1.5} fill={color} />;
  }
  if (shape === 'circle') return <Circle cx={cx} cy={cy} r={r} fill={color} />;
  const d = r * 1.35;
  const points =
    shape === 'diamond'
      ? `${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}`
      : `${cx},${cy - d} ${cx + d},${cy + d * 0.8} ${cx - d},${cy + d * 0.8}`;
  return <Polygon points={points} fill={color} />;
}

/**
 * One Monday–Sunday week. The pills above the plot switch metrics on and off, so
 * several can be compared; at least one always stays on.
 */
export function TrajectoryChart({
  metrics,
  weekdays,
  levels,
  eventDate,
  eventLabel,
}: TrajectoryChartProps) {
  const { colors, chartColors } = useTenantTheme();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [width, setWidth] = useState(0);

  if (metrics.length === 0) return null;

  // Colour and shape follow the metric, so they do not change as others are toggled
  const series = metrics.map((metric, index) => ({
    ...metric,
    index,
    color: chartColors[COLOR_ORDER[index % COLOR_ORDER.length]],
  }));
  const chosen = series.filter((m) => selectedIds.includes(m.id));
  const shown = chosen.length > 0 ? chosen : [series[0]];
  const week = metrics[0].week;

  const toggle = (id: string) => {
    Haptics.selectionAsync();
    const ids = shown.map((m) => m.id);
    if (!ids.includes(id)) setSelectedIds([...ids, id]);
    else if (ids.length > 1) setSelectedIds(ids.filter((other) => other !== id));
  };

  const x = (i: number) => AXIS_W + PAD_X + (i / 6) * (width - AXIS_W - PAD_X * 2);
  const y = (value: number) => BASE - (Math.max(0, Math.min(100, value)) / 100) * (BASE - TOP);

  // One metric reads on its own scale; different scales only share relative levels
  const single = shown.length === 1 ? shown[0] : null;
  const ticks = single ? axisTicks(single.scale) : levels;
  const endLabels =
    single?.scale.minLabel && single.scale.maxLabel
      ? `${single.scale.min} = ${single.scale.minLabel} · ${single.scale.max} = ${single.scale.maxLabel}`
      : null;

  const lines = shown.map((m) => {
    const points = m.week.flatMap((day, i) =>
      day.value === null ? [] : [{ x: x(i), y: y(day.value) }]
    );
    return {
      ...m,
      points,
      path: points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' '),
    };
  });
  const eventIndex = eventDate
    ? week.findIndex((day) => new Date(day.time).toDateString() === eventDate.toDateString())
    : -1;

  const summary = shown
    .map((m) => {
      const days = m.week
        .filter((day) => day.value !== null)
        .map(
          (day) =>
            `${weekdays[new Date(day.time).getDay()]} ${fromPercent(day.value!, m.scale)}${
              m.scale.unit ? ` ${m.scale.unit}` : ''
            }`
        )
        .join(', ');
      return `${m.id}: ${days}`;
    })
    .join('; ');

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.pills}>
        {series.map((metric) => {
          const active = shown.some((m) => m.id === metric.id);
          return (
            <PressableScale
              key={metric.id}
              accessibilityRole="checkbox"
              accessibilityLabel={metric.id}
              accessibilityState={{ checked: active }}
              aria-checked={active}
              onPress={() => toggle(metric.id)}
              contentStyle={[
                styles.pill,
                {
                  backgroundColor: active ? colors.ink : colors.surfaceMuted,
                  borderColor: active ? colors.ink : colors.border,
                },
              ]}
            >
              {active ? (
                // The marker doubles as the legend, on a light disc so every colour reads
                <View style={[styles.markerDisc, { backgroundColor: colors.surface }]}>
                  <Svg width={12} height={12} accessible={false}>
                    <Marker index={metric.index} cx={6} cy={6} color={metric.color} />
                  </Svg>
                </View>
              ) : null}
              <Text
                numberOfLines={1}
                style={[styles.pillText, { color: active ? colors.onPrimary : colors.inkSecondary }]}
              >
                {metric.label}
              </Text>
            </PressableScale>
          );
        })}
      </View>

      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessible
        accessibilityRole="image"
        accessibilityLabel={summary}
      >
        {width > 0 ? (
          <Svg width={width} height={HEIGHT}>
            {[0, 50, 100].map((percent, i) => (
              <SvgText
                key={percent}
                x={0}
                y={y(percent) + 4}
                fontSize="10.5"
                fontFamily={Platform.OS === 'web' ? BRAND.fonts.mono : undefined}
                fill={colors.inkMuted}
              >
                {ticks[i]}
              </SvgText>
            ))}
            {[100, 50].map((tick) => (
              <Line
                key={tick}
                x1={AXIS_W}
                y1={y(tick)}
                x2={width}
                y2={y(tick)}
                stroke={colors.border}
                strokeWidth="1"
                strokeDasharray="3 4"
              />
            ))}
            <Line x1={AXIS_W} y1={BASE} x2={width} y2={BASE} stroke={colors.border} strokeWidth="1.5" />

            {eventIndex !== -1 ? (
              <Line
                x1={x(eventIndex)}
                y1={TOP}
                x2={x(eventIndex)}
                y2={BASE}
                stroke={colors.inkMuted}
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />
            ) : null}

            {lines.map((line) => (
              <React.Fragment key={line.id}>
                {line.points.length > 1 ? (
                  <Path
                    d={line.path}
                    fill="none"
                    stroke={line.color}
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={SERIES_DASH[line.index % SERIES_DASH.length]}
                  />
                ) : null}
                {line.points.map((p) => (
                  <Marker key={p.x} index={line.index} cx={p.x} cy={p.y} color={line.color} />
                ))}
              </React.Fragment>
            ))}

            {week.map((day, i) => (
              <SvgText
                key={day.time}
                x={x(i)}
                y={HEIGHT - 14}
                fontSize="10.5"
                fontFamily={Platform.OS === 'web' ? BRAND.fonts.mono : undefined}
                fill={colors.inkMuted}
                textAnchor="middle"
              >
                {weekdays[new Date(day.time).getDay()]}
              </SvgText>
            ))}
          </Svg>
        ) : (
          <View style={{ height: HEIGHT }} />
        )}
      </View>

      {endLabels ? (
        <Text style={[styles.note, { color: colors.inkMuted }]}>{endLabels}</Text>
      ) : null}
      {eventIndex !== -1 ? (
        <Text style={[styles.note, { color: colors.inkMuted }]}>┆ {eventLabel}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pill: {
    minHeight: 36,
    maxWidth: 240,
    paddingHorizontal: 14,
    borderRadius: BRAND.radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  markerDisc: {
    width: 18,
    height: 18,
    borderRadius: BRAND.radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillText: {
    fontSize: BRAND.fontSize.sm,
    fontWeight: '600',
  },
  note: {
    fontSize: BRAND.fontSize.xs,
  },
});
