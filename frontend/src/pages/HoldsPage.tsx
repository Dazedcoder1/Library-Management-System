import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { holdsApi } from '../api/endpoints'
import { errorMessage } from '../api/client'
import { HoldsTable } from '../components/HoldsTable'
import { Pagination } from '../components/Pagination'
import { Card, EmptyState, PageHeader, Skeleton, Tabs } from '../components/ui'

type Filter = 'ALL' | 'READY' | 'WAITING'

export default function HoldsPage() {
  const [tab, setTab] = useState<Filter>('READY')
  const [page, setPage] = useState(0)
  const holds = useQuery({
    queryKey: ['holds', tab, page],
    queryFn: () => holdsApi.list({ status: tab, page, size: 20 }),
    placeholderData: keepPreviousData,
  })

  return (
    <>
      <PageHeader title="Holds" description="Books members have reserved. Ready holds are waiting on the hold shelf." />
      <Card>
        <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <Tabs
            value={tab}
            onChange={(v) => {
              setTab(v)
              setPage(0)
            }}
            items={[
              { value: 'READY', label: 'Ready for pickup' },
              { value: 'WAITING', label: 'Waiting' },
              { value: 'ALL', label: 'All active' },
            ]}
          />
        </div>
        {holds.isLoading && (
          <div className="space-y-2 p-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        )}
        {holds.isError && <EmptyState title="Couldn't load holds" description={errorMessage(holds.error)} />}
        {holds.data && (
          <>
            <HoldsTable
              holds={holds.data.content}
              showMember
              staffActions
              emptyTitle={tab === 'READY' ? 'Nothing on the hold shelf' : 'No holds waiting'}
            />
            <div className="px-4">
              <Pagination page={holds.data.page} totalPages={holds.data.totalPages} totalElements={holds.data.totalElements} onChange={setPage} />
            </div>
          </>
        )}
      </Card>
    </>
  )
}
