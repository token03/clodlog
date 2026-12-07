import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { GlassBackground, GlassScope } from './LiquidGlass';

type PresentSheet = (render: (close: () => void) => ReactNode) => void;

const SheetHostContext = createContext<PresentSheet | null>(null);

/** Renders one sheet above every navigator, including the tab bar, frosting the whole app behind it */
export function SheetHost({ children }: { children: ReactNode }) {
  const [sheet, setSheet] = useState<ReactNode>(null);

  const close = useCallback(() => setSheet(null), []);
  const present = useCallback<PresentSheet>((render) => setSheet(render(close)), [close]);

  return (
    <SheetHostContext.Provider value={present}>
      <GlassScope>
        <GlassBackground>{children}</GlassBackground>
        {sheet}
      </GlassScope>
    </SheetHostContext.Provider>
  );
}

export function usePresentSheet(): PresentSheet {
  const present = useContext(SheetHostContext);
  if (!present) throw new Error('usePresentSheet must be used inside SheetHost');
  return present;
}
