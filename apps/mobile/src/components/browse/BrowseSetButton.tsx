import { Button, styled, XStack, Text } from 'tamagui'
import { Image } from 'expo-image'
import React from 'react'
import { useRouter } from 'expo-router'
import { CardSet } from '@clodlog/shared'

interface BrowseSetButtonProps {
  key: string
  set: CardSet
}

const StyledButton = styled(Button, {
  chromeless: true,
  width: '100%',
  borderRadius: 0,
})

const StyledXStack = styled(XStack, {
  justifyContent: 'space-between',
  alignItems: 'center',
  w: '100%',
})

export const BrowseSetButton = ({ set }: BrowseSetButtonProps) => {
  const router = useRouter()

  const handlePress = () => {
    router.push({
      pathname: '/card/search',
      params: { setId: set.id },
    })
  }

  return (
    <StyledButton onPress={handlePress}>
      <StyledXStack>
        <Image
          style={{ width: 70, height: 50 }}
          source={{ uri: set.images.logo, }}
          contentFit={'contain'}
        />
        <Text>{set.name}</Text>
      </StyledXStack>
    </StyledButton>
  )
}