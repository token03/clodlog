import { FlatList, StyleSheet, type ListRenderItem } from 'react-native';
import type { CardSet } from '@clodlog/shared';
import { SET_TILE_WIDTH, SetTile } from './SetTile';

const RAIL_GUTTER = 16;
const TILE_GAP = 10;

const renderSetTile: ListRenderItem<CardSet> = ({ item }) => <SetTile set={item} />;

const keyExtractor = (set: CardSet) => set.id;

const getItemLayout = (_: unknown, index: number) => ({
  length: SET_TILE_WIDTH + TILE_GAP,
  offset: RAIL_GUTTER + (SET_TILE_WIDTH + TILE_GAP) * index,
  index,
});

export function SetRail({ sets }: { sets: CardSet[] }) {
  return (
    <FlatList
      horizontal
      data={sets}
      renderItem={renderSetTile}
      keyExtractor={keyExtractor}
      getItemLayout={getItemLayout}
      initialNumToRender={3}
      maxToRenderPerBatch={4}
      windowSize={5}
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}
    />
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: RAIL_GUTTER,
    gap: TILE_GAP,
  },
});
