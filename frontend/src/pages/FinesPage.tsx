import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { finesApi } from '../api/endpoints'
import { errorMessage } from '../api/client'
import { useMoney } from '../hooks/settings'
import { FinesTable } from '../components/FinesTable'
import { AddFineModal } from '../components/AddFineModal'
import { Pagination } from '../components/Pagination'
import { Button, Card, EmptyState, PageHeader, Skeleton, Tabs } from '../components/ui'

type Filter = 'UNPAID' | 'PAID' | 'WAIVED' | 'ALL'

export default function FinesPage() {
  const money = useMoney()
  const [tab, setTab] = useState<Filter>('UNPAID')
  const [page, setPage] = useState(0)
  const [adding, setAdding] = useState(false)
  const fines = useQuery({
    queryKey: ['fines', tab, page],
    queryFn: () => finesApi.list({ status: tab, page, size: 20 }),
    placeholderData: keepPreviousData,
  })
  const pageTotal = fines.data?.content.filter((f) => f.status === 'UNPAID').reduce((s, f) => s + f.amount, 0) ?? 0

  return (
    <>
      <PageHeader
        title="Fines"
        description="Late fees, lost items and other charges."
        actions={
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus className="size-4" /> Add fine
          </Button>
        }
      />
      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <Tabs
            value={tab}
            onChange={(v) => {
              setTab(v)
              setPage(0)
            }}
            items={[
              { value: 'UNPAID', label: 'Unpaid' },
              { value: 'PAID', label: 'Paid' },
              { value: 'WAIVED', label: 'Waived' },
              { value: 'ALL', label: 'All' },
            ]}
          />
          {tab === 'UNPAID' && pageTotal > 0 && (
            <p className="text-sm text-slate-500">
              Unpaid on this page: <span className="font-semibold text-rose-600 dark:text-rose-400">{money(pageTotal)}</span>
            </p>
          )}
        </div>
        {fines.isLoading && (
          <div className="space-y-2 p-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        )}
        {fines.isError && <EmptyState title="Couldn't load fines" description={errorMessage(fines.error)} />}
        {fines.data && (
          <>
            <FinesTable fines={fines.data.content} showMember staffActions emptyTitle={tab === 'UNPAID' ? 'No unpaid fines' : 'No fines here'} />
            <div className="px-4">
              <Pagination page={fines.data.page} totalPages={fines.data.totalPages} totalElements={fines.data.totalElements} onChange={setPage} />
            </div>
          </>
        )}
      </Card>
      <AddFineModal open={adding} onClose={() => setAdding(false)} />
    </>
  )
}
