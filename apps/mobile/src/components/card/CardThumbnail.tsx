import { Image } from 'expo-image';
import { styled, YStack, GetProps } from 'tamagui';

const placeholder = require('../../../assets/back.png');

const CardWrapper = styled(YStack, {
  width: '100%',
  aspectRatio: 2.5 / 3.5,
  bc: 'transparent',
  borderRadius: '$4',
  overflow: 'hidden',
});

interface CardThumbnailProps {
  uri: string;
  onPress?: () => void;
}

export function CardThumbnail({ uri, onPress }: CardThumbnailProps) {
  return (
    <CardWrapper onPress={onPress}>
      <Image
        style={{ flex: 1, width: '100%' }} 
        source={uri}
        placeholder={placeholder}
        contentFit="cover"
        transition={500}
        recyclingKey={uri} 
      />
    </CardWrapper>
  );
}