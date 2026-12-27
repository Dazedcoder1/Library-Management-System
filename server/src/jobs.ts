import type { Deps } from './context'
import { loadSettings, notify, record, releaseCopy } from './model'
import { resumeTexts } from './texts'
import { plusDays } from './time'

/**
 * Housekeeping, run every 15 minutes by Neon's schedule trigger: expires holds nobody collected, sends
 * reminders for books due soon or overdue, and carries on a book-text download that stopped part way.
 * It only does what is already due, so an extra run does no harm.
 */
export async function runJobs(deps: Deps) {
  const { db, now } = deps
  const expired = await expireHolds(deps)

  const reminders = await db.tx(async (tx) => {
    const at = now()
    let sent = 0
    // A ready hold gets one reminder when its pickup time has less than a day left.
    const pickup = await tx.query(
      `select h.id, h.member_id, h.book_id, h.ready_at, b.title from holds h join books b on b.id = h.book_id
       where h.status = 'READY' and h.expires_at between $1 and $2
         and not exists (select 1 from notifications n where n.user_id = h.member_id and n.type = 'HOLD_REMINDER'
                         and n.link = '/books/' || h.book_id and n.created_at >= h.ready_at)
       for update of h`, [at, plusDays(at, 1)])
    for (const h of pickup) {
      await notify(tx, h.member_id, 'HOLD_REMINDER', `Last day to collect: ${h.title}`,
        'Your hold is still waiting at the desk. Please collect it within a day, or it goes to the next person.', `/books/${h.book_id}`, at)
      sent++
    }
    return sent
  })
  return finish(deps, expired, reminders)
}

/** Expires ready holds nobody collected in time and passes each copy to the next person waiting. */
export async function expireHolds(deps: Deps): Promise<number> {
  const { db, now } = deps
  return db.tx(async (tx) => {
    const at = now()
    const s = await loadSettings(tx)
    const holds = await tx.query(
      `select h.id, h.book_id, h.member_id, h.copy_id, b.title, u.full_name from holds h
       join books b on b.id = h.book_id join users u on u.id = h.member_id
       where h.status = 'READY' and h.expires_at < $1 order by h.expires_at, h.id for update of h`, [at])
    for (const h of holds) {
      await tx.query("update holds set status = 'EXPIRED', copy_id = null where id = $1", [h.id])
      await notify(tx, h.member_id, 'HOLD_EXPIRED', `Hold expired: ${h.title}`,
        'The pickup time ran out, so the copy went to the next person.', `/books/${h.book_id}`, at)
      await record(tx, null, 'HOLD_EXPIRED', `expired ${h.full_name}'s hold on ${h.title}`, at, { type: 'BOOK', id: h.book_id })
      if (h.copy_id !== null) {
        await tx.query("update copies set status = 'AVAILABLE' where id = $1", [h.copy_id])
        await releaseCopy(tx, h.copy_id, s, at)
      }
    }
    return holds.length
  })
}

async function finish(deps: Deps, expired: number, pickupReminders: number) {
  const { db, now } = deps
  const loanReminders = await db.tx(async (tx) => {
    const at = now()
    let sent = 0
    const dueSoon = await tx.query(
      `select l.id, l.member_id, b.title from loans l join copies c on c.id = l.copy_id join books b on b.id = c.book_id
       where l.status = 'ACTIVE' and l.due_at between $1 and $2 and not l.due_soon_notified for update of l`, [at, plusDays(at, 2)])
    for (const l of dueSoon) {
      await notify(tx, l.member_id, 'DUE_SOON', `Due soon: ${l.title}`, 'Please return or renew it in the next two days.', '/account', at)
      await tx.query('update loans set due_soon_notified = true where id = $1', [l.id])
      sent++
    }
    const overdue = await tx.query(
      `select l.id, l.member_id, b.title from loans l join copies c on c.id = l.copy_id join books b on b.id = c.book_id
       where l.status = 'ACTIVE' and l.due_at < $1 and not l.overdue_notified for update of l`, [at])
    for (const l of overdue) {
      await notify(tx, l.member_id, 'OVERDUE', `Overdue: ${l.title}`,
        "This book is past its due date. A daily late fee applies until it's returned.", '/account', at)
      await tx.query('update loans set overdue_notified = true where id = $1', [l.id])
      sent++
    }
    return sent
  })

  const reminders = pickupReminders + loanReminders
  const textsResumed = await resumeTexts(deps)
  if (expired > 0 || reminders > 0) console.log(`Housekeeping: ${expired} holds expired, ${reminders} reminders sent`)
  return { expired, reminders, textsResumed }
}
