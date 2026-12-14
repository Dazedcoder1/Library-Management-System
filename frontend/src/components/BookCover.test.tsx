import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { BookCover } from './BookCover'

describe('BookCover', () => {
  it('shows the cover image when there is one', () => {
    render(<BookCover title="Dune" coverUrl="https://example.com/dune.jpg" />)
    const img = screen.getByRole('img', { name: 'Cover of Dune' })
    expect(img.tagName).toBe('IMG')
    expect(img).toHaveAttribute('src', 'https://example.com/dune.jpg')
  })

  it('draws a generated cover when there is no image', () => {
    render(<BookCover title="Dune" authors="Frank Herbert" coverUrl={null} />)
    expect(screen.getByTestId('generated-cover')).toHaveTextContent('Dune')
    expect(screen.getByText('Frank Herbert')).toBeInTheDocument()
  })

  it('falls back to a generated cover when the image fails to load', () => {
    render(<BookCover title="Dune" coverUrl="https://example.com/broken.jpg" />)
    fireEvent.error(screen.getByRole('img', { name: 'Cover of Dune' }))
    expect(screen.getByTestId('generated-cover')).toBeInTheDocument()
  })
})
