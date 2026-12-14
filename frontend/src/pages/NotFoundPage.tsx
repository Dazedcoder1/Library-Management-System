import { Link } from 'react-router-dom'
import { BookX } from 'lucide-react'
import { Button, EmptyState } from '../components/ui'

export function NotFoundPage() {
  return (
    <EmptyState
      className="py-24"
      icon={<BookX className="size-6" />}
      title="This page isn't on our shelves"
      description="The link may be old, or the page has moved."
      action={
        <Link to="/catalogue">
          <Button>Go to the catalogue</Button>
        </Link>
      }
    />
  )
}
