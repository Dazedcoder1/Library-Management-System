import type { Deps } from './context'
import { alertStaff, loadSettings, notify, record, releaseCopy } from './model'
import { pruneAttempts } from './limits'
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
      `select h.id, h.member_id, h.book_id, h.ready_at, h.expires_at, b.title, u.card_number from holds h join books b on b.id = h.book_id
       join users u on u.id = h.member_id
       where h.status = 'READY' and h.expires_at between $1 and $2
         and not exists (select 1 from notifications n where n.user_id = h.member_id and n.type = 'HOLD_REMINDER'
                         and n.link = '/books/' || h.book_id and n.created_at >= h.ready_at)
       for update of h`, [at, plusDays(at, 1)])
    for (const h of pickup) {
      await notify(tx, h.member_id, 'HOLD_REMINDER', `Last day to collect: ${h.title}`,
        'Your hold is still waiting at the desk. Please collect it within a day, or it goes to the next person.', `/books/${h.book_id}`, at)
      await alertStaff(tx, 'STAFF_EXPIRING', `Collection ends soon: ${h.title}`,
        `The hold for card ${h.card_number} ends within a day. If nobody collects it, the copy goes to the next person.`,
        '/holds?status=READY', `expiring:${h.id}:${new Date(h.ready_at).getTime()}`, at)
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
      `select l.id, l.member_id, b.title, c.barcode from loans l join copies c on c.id = l.copy_id join books b on b.id = c.book_id
       where l.status = 'ACTIVE' and l.due_at < $1 and not l.overdue_notified for update of l`, [at])
    for (const l of overdue) {
      await notify(tx, l.member_id, 'OVERDUE', `Overdue: ${l.title}`,
        "This book is past its due date. A daily late fee applies until it's returned.", '/account', at)
      await tx.query('update loans set overdue_notified = true where id = $1', [l.id])
      sent++
    }
    // Staff get one alert for every book that went overdue since the last run, not one per book.
    if (overdue.length > 0) {
      const first = overdue[0]
      await alertStaff(tx, 'STAFF_OVERDUE',
        overdue.length === 1 ? `Overdue: ${first.title}` : `${overdue.length} books went overdue`,
        overdue.length === 1
          ? `Copy ${first.barcode} is past its due date.`
          : `${overdue.slice(0, 3).map((l) => l.title).join(', ')}${overdue.length > 3 ? ` and ${overdue.length - 3} more` : ''} are past their due dates.`,
        '/circulation?tab=OVERDUE', `overdue:${overdue.map((l) => l.id).sort((a, b) => a - b)[0]}`, at)
    }
    // A book people are waiting for that has no copy anyone could borrow needs a librarian's attention.
    const stuck = await tx.query(
      `select b.id, b.title, (select min(h.id) from holds h where h.book_id = b.id and h.status = 'WAITING') as head,
              (select count(*) from holds h where h.book_id = b.id and h.status = 'WAITING') as waiting
       from books b
       where exists (select 1 from holds h where h.book_id = b.id and h.status = 'WAITING')
         and not exists (select 1 from copies c where c.book_id = b.id and c.status in ('AVAILABLE', 'ON_LOAN', 'ON_HOLD_SHELF'))`)
    for (const b of stuck) {
      await alertStaff(tx, 'STAFF_INVENTORY', `No usable copies: ${b.title}`,
        `${b.waiting} ${Number(b.waiting) === 1 ? 'person is' : 'people are'} waiting, but every copy is damaged, lost or withdrawn.`,
        `/books/${b.id}`, `nocopies:${b.id}:${b.head}`, at)
    }
    return sent
  })

  const reminders = pickupReminders + loanReminders
  await pruneAttempts(deps.db, deps.now())
  const textsResumed = await resumeTexts(deps)
  if (expired > 0 || reminders > 0) console.log(`Housekeeping: ${expired} holds expired, ${reminders} reminders sent`)
  return { expired, reminders, textsResumed }
}
