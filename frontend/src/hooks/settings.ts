import { useQuery } from '@tanstack/react-query'
import { settingsApi } from '../api/endpoints'
import type { Settings } from '../api/types'
import { formatMoney, formatPrice } from '../lib/format'

export const DEFAULT_SETTINGS: Settings = {
  libraryName: 'Shelfwise Library',
  currency: 'INR',
  loanDays: 14,
  renewalDays: 14,
  maxRenewals: 2,
  maxActiveLoans: 5,
  finePerDay: 5,
  maxFinePerLoan: 200,
  lostItemFee: 500,
  holdPickupDays: 3,
  fineBlockThreshold: 100,
  announcement: null,
  allowRegistration: true,
  readerEnabled: true,
}

export function useSettings(): Settings {
  const { data } = useQuery({ queryKey: ['settings'], queryFn: settingsApi.get, staleTime: 10 * 60_000 })
  return data ?? DEFAULT_SETTINGS
}

export function useMoney(): (amount: number | null | undefined) => string {
  const { currency } = useSettings()
  return (amount) => formatMoney(amount, currency)
}

export function usePrice(): (amount: number) => string {
  const { currency } = useSettings()
  return (amount) => formatPrice(amount, currency)
}
