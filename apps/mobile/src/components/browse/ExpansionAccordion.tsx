import { CardSet } from '@clodlog/shared';
import { Accordion, styled, Text } from 'tamagui'; 
import { BrowseSetButton } from './BrowseSetButton';

interface ExpansionAccordionProps {
  setsBySeries: Record<string, CardSet[]>;
}

const StyledAccordionTrigger = styled(Accordion.Trigger, {
  flexDirection: 'row',
  borderWidth: 1,
  borderColor: '$borderColor',
});

const StyledAccordionContent = styled(Accordion.Content, {
  transition: '300ms',
  exitStyle: { opacity: 0 },
  forceMount: true,
  flex: 1,
  padding: 0,
});


export const ExpansionAccordion = ({ setsBySeries }: ExpansionAccordionProps) => {
  return (
    <Accordion type="multiple">
      {Object.entries(setsBySeries).reverse().map(([seriesName, sets]) => (
        <Accordion.Item key={seriesName} value={seriesName} m={-1}>
          <StyledAccordionTrigger>
            <Text>{seriesName}</Text>
          </StyledAccordionTrigger>
          <Accordion.HeightAnimator transition="300ms">
            <StyledAccordionContent>
              <>
                {sets.map((set) => (
                  <BrowseSetButton key={set.id} set={set} />
                ))}
              </>
            </StyledAccordionContent>
          </Accordion.HeightAnimator>
        </Accordion.Item>
      ))}
    </Accordion>
  );
};