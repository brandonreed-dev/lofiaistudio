import { ModelParamsDrawer } from '../../shared/params/ModelParamsDrawer';
import { TextParamsPanel } from './TextParamsPanel';

interface ChatParamsDrawerProps {
  onClose: () => void;
}

/**
 * The parameters drawer from the mock: a right-hand overlay over the chat that
 * wraps the chat's {@link TextParamsPanel}. The panel owns the open flag, so
 * this part only needs the close callback.
 */
export function ChatParamsDrawer({ onClose }: ChatParamsDrawerProps) {
  return (
    <ModelParamsDrawer label="Parameters" onClose={onClose}>
      <TextParamsPanel />
    </ModelParamsDrawer>
  );
}
