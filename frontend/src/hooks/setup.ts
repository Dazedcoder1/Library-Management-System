import { useQuery } from '@tanstack/react-query'
import { DEMO } from '../api/client'
import { authApi } from '../api/endpoints'
import type { SetupStatus } from '../api/types'

const DEMO_STATUS: SetupStatus = { needsSetup: false, demoAccounts: true }

/** Whether this library still needs its first admin account. The demo build never does. */
export function useSetupStatus(): { status: SetupStatus | undefined; loading: boolean } {
  const { data, isLoading } = useQuery({
    queryKey: ['setup-status'],
    queryFn: authApi.setupStatus,
    enabled: !DEMO,
    staleTime: 5 * 60_000,
    retry: 1,
  })
  if (DEMO) return { status: DEMO_STATUS, loading: false }
  return { status: data, loading: isLoading }
}
