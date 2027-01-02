/** The test ticket as the phone draws it for a network printer: what is on the screen is what prints. */
import { useImperativeHandle, useRef, type Ref } from 'react';
import { View } from 'react-native';
import Svg, { Line, Rect, Text } from 'react-native-svg';
import { testLines } from '@/lib/printers';
import { radius } from '@/lib/theme';

const GAP = 1.45;
/** Resolves to the picture as base64. */
export interface Drawn { png: () => Promise<string> }
export function TestTicket({ name, width, ref }: { name: string; width: number; ref: Ref<Drawn> }) {
  const svg = useRef<Svg>(null);
  const lines = testLines(name, width);
  const height = Math.ceil(lines.reduce((n, l) => n + l.size * GAP, 40));
  useImperativeHandle(ref, () => ({
    png: () => new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error('The phone could not draw the ticket.')), 8000);
      svg.current?.toDataURL((data) => { clearTimeout(timer); done(data.replace(/\s/g, '')); }, { width, height });
    }),
  }), [width, height]);
  const at = lines.map((_, i) => lines.slice(0, i + 1).reduce((n, l) => n + l.size * GAP, 12));
  return (
    <View accessible accessibilityLabel="The test ticket" style={{ alignItems: 'center' }}>
      <View style={{ width: '70%', aspectRatio: width / height, borderRadius: radius.sm, overflow: 'hidden' }}>
        <Svg ref={svg} width="100%" height="100%" viewBox={`0 0 ${width} ${height}`}>
          <Rect x={0} y={0} width={width} height={height} fill="#fff" />
          {/* Both edges: a line that is missing shows that the paper size is wrong. */}
          {[2, width - 2].map((x) => <Line key={x} x1={x} x2={x} y1={0} y2={height} stroke="#000" strokeWidth={4} />)}
          {lines.map((l, i) => <Text key={i} x={l.center ? width / 2 : 16} y={at[i]} textAnchor={l.center ? 'middle' : 'start'} fontSize={l.size} fontWeight={l.bold ? 'bold' : 'normal'} fill="#000">{l.text}</Text>)}
        </Svg>
      </View>
    </View>
  );
}
