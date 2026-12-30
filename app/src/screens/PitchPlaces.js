import { View } from 'react-native';
import { MIDFIELD } from '../lineupHelp';
import { T } from '../ui';

// The name of an empty place, faint enough to stay behind the players
export const PlaceName = ({ children }) => <T style={{ fontSize: 10, fontWeight: '700', color: '#6FA58A' }}>{children}</T>;

// Three bands across the pitch: AMF, CMF and DMF
export const MidfieldRows = () => MIDFIELD.map(([name, top], i) => (
  <View key={name} pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: `${top - 6}%`, height: '14.5%', backgroundColor: i === 1 ? 'rgba(198,255,52,0.05)' : 'rgba(124,58,237,0.13)' }} />
));
