import { Card, Muted, Screen, T, Title } from '../ui';

export default function Locked({ name }) {
  return (
    <Screen>
      <Title>{name}</Title>
      <Card style={{ alignItems: 'center', paddingVertical: 40 }}>
        <T style={{ fontSize: 18, fontWeight: '600' }}>Coming soon</T>
        <Muted>This part of the game is not open yet.</Muted>
      </Card>
    </Screen>
  );
}
