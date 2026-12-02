// 能力面板宿主——所有治理类弹层只在这里挂载一次。
// 左导航与右栏只写 uiStore.activeModal，避免同一面板被挂两遍、状态各一份。

import { useEffect } from 'react';
import { JudgePanelModal } from '../agent/JudgePanelModal';
import { PolicyVersionsModal } from '../agent/PolicyVersionsModal';
import { RsiDashboardModal } from '../agent/RsiDashboardModal';
import { RsiSelfIterationDashboard } from '../agent/RsiSelfIterationDashboard';
import { RsiIterationGate } from '../agent/RsiIterationGate';
import { EvolutionProductPanel } from '../agent/EvolutionProductPanel';
import { SandboxPermissionModal } from '../settings/SandboxPermissionModal';
import { ToolSkillModal } from './ToolSkillModal';
import { Modal } from '../common/Modal';
import { useServerSessionStore } from '../../stores/serverSessionStore';
import { useUiStore } from '../../stores/uiStore';

/** URL 直达：?rsi=1&evolution-product=1&session=<id> 打开即展开对应面板（交接 / 演示用）。 */
function readDeepLink(): { rsi: boolean; evolutionProduct: boolean; sessionId: string | null } {
  if (typeof window === 'undefined') return { rsi: false, evolutionProduct: false, sessionId: null };
  const params = new URLSearchParams(window.location.search);
  return { rsi: params.get('rsi') === '1', evolutionProduct: params.get('evolution-product') === '1', sessionId: params.get('session') };
}

export function CapabilityHost() {
  const activeModal = useUiStore((s) => s.activeModal);
  const openCapability = useUiStore((s) => s.openCapability);
  const closeCapability = useUiStore((s) => s.closeCapability);
  const activeSessionId = useServerSessionStore((s) => s.activeSessionId);

  useEffect(() => {
    const { rsi, evolutionProduct } = readDeepLink();
    if (rsi) openCapability('rsi');
    if (evolutionProduct) openCapability('evolution-product');
  }, [openCapability]);

  const sessionId = readDeepLink().sessionId ?? activeSessionId;

  return (
    <>
      <JudgePanelModal open={activeModal === 'judge'} onClose={closeCapability} />
      <PolicyVersionsModal open={activeModal === 'policy'} onClose={closeCapability} />
      <RsiDashboardModal open={activeModal === 'rsi'} onClose={closeCapability} sessionId={sessionId} />
      <RsiSelfIterationDashboard open={activeModal === 'rsi-live'} onClose={closeCapability} />
      <EvolutionProductPanel open={activeModal === 'evolution-product'} onClose={closeCapability} sessionId={sessionId} />
      <SandboxPermissionModal open={activeModal === 'sandbox'} onClose={closeCapability} />
      <ToolSkillModal open={activeModal === 'skills'} onClose={closeCapability} />
      <Modal
        open={activeModal === 'iteration'}
        onClose={closeCapability}
        title="自我迭代闸门"
        maxWidth={880}
      >
        <RsiIterationGate />
      </Modal>
    </>
  );
}
