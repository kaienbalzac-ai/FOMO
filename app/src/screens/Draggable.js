import { useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';

// Something a finger can tap or drag. A Pressable keeps every touch for itself, so this is a plain View.
// onMove and onDrop get how far the finger has gone since it came down.
export default function Draggable({ label, onTap, onStart, onMove, onDrop, onCancel, fixed, style, children }) {
  const from = useRef(null), box = useRef(null);
  // A long press on an Android browser asks for a menu, and that would take the player out of the finger
  useEffect(() => {
    const at = box.current;
    if (Platform.OS !== 'web' || !at?.addEventListener) return undefined;
    const stop = (event) => { event.preventDefault(); event.stopPropagation(); };
    at.addEventListener('contextmenu', stop);
    return () => at.removeEventListener('contextmenu', stop);
  }, []);
  const gone = ({ nativeEvent: { pageX, pageY } }) => ({ dx: pageX - from.current.x, dy: pageY - from.current.y });
  return (
    <View ref={box} accessible accessibilityRole="button" accessibilityLabel={label} onAccessibilityTap={onTap}
      onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => !fixed} onResponderTerminationRequest={() => false}
      onResponderGrant={({ nativeEvent: { pageX, pageY } }) => { from.current = { x: pageX, y: pageY, moved: false }; return true; /* the page must not scroll now */ }}
      onResponderMove={(event) => {
        if (!from.current || fixed) return;
        const { dx, dy } = gone(event);
        if (!from.current.moved && Math.hypot(dx, dy) < 7) return;
        if (!from.current.moved) { from.current.moved = true; onStart?.(); }
        onMove?.(dx, dy);
      }}
      onResponderRelease={(event) => {
        const start = from.current;
        if (!start) return;
        const { dx, dy } = gone(event);
        from.current = null;
        if (start.moved) onDrop?.(dx, dy); else onTap?.();
      }}
      onResponderTerminate={() => { from.current = null; onCancel?.(); }}
      style={[Platform.OS === 'web' && { touchAction: 'none', userSelect: 'none', cursor: fixed ? 'pointer' : 'grab' }, style]}>
      {children}
    </View>
  );
}
