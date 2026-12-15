/** Chat, calendar and notifications wired together the way the composition root should do it. */
import { describe, expect, it } from 'vitest';
import type { AssignmentId, Result, SubjectId, UserId } from '@/shared/contracts';
import { createConversationAudience } from '../communication/integration';
import { createChatWorld, uuid as chatUuid } from '../communication/testing/world';
import { createReminderJobHandler } from '../schedule/integration';
import { CreateEventRequest } from '../schedule/schemas';
import { createScheduleWorld } from '../schedule/testing/world';
import { registerNotificationHandlers } from './integration';
import { createNotificationWorld } from './testing/world';

const value = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`expected success, got ${r.error.code}`);
  return r.value;
};
const nobody = {
  conversations: { describe: () => Promise.resolve(null) },
  calendar: { notificationAudience: () => Promise.resolve([] as UserId[]) },
  learning: { assignmentAudience: () => Promise.resolve([] as UserId[]) },
};
const SECRET = 'PRIVATE-MARKER-do-not-copy';

describe('cross-module notifications', () => {
  it('turns a private message into one content-free notification', async () => {
    const chat = createChatWorld();
    const n = createNotificationWorld();
    const alice = n.adopt(chat.member());
    const bob = n.adopt(chat.member());
    registerNotificationHandlers(chat.events, n.notifications, {
      ...nobody,
      conversations: createConversationAudience(chat.repo),
    });
    const { conversation } = value(
      await chat.chat.openPrivateConversation(alice, { otherUserId: bob.userId }),
    );
    const request = { clientMessageId: chatUuid(500), body: SECRET, attachmentFileIds: [] };
    value(await chat.chat.sendMessage(alice, conversation.id, request));
    value(await chat.chat.sendMessage(alice, conversation.id, request));

    const mine = value(await n.notifications.list(bob, { limit: 10 })).items;
    expect(mine).toHaveLength(1);
    expect(mine[0]?.payload).toEqual({
      conversationId: conversation.id,
      conversationType: 'private',
    });
    expect(value(await n.notifications.unreadCount(alice))).toEqual({ count: 0 });
    expect(JSON.stringify(n.repo.dump()).includes(SECRET)).toBe(false);
  });

  it('does not create a row per member for class chat', async () => {
    const chat = createChatWorld();
    const n = createNotificationWorld();
    const alice = n.adopt(chat.member());
    n.adopt(chat.member());
    registerNotificationHandlers(chat.events, n.notifications, {
      ...nobody,
      conversations: createConversationAudience(chat.repo),
    });
    const { classId } = await chat.groupIds(alice);
    value(
      await chat.chat.sendMessage(alice, classId, {
        clientMessageId: chatUuid(501),
        body: 'hello',
        attachmentFileIds: [],
      }),
    );
    expect(n.repo.dump()).toHaveLength(0);
  });

  it('notifies on event creation and delivers a reminder once', async () => {
    const n = createNotificationWorld();
    const s = createScheduleWorld({ notifier: n.notifications });
    const manager = n.adopt(s.manager());
    const member = n.adopt(s.member());
    registerNotificationHandlers(s.events, n.notifications, {
      ...nobody,
      calendar: s.schedule,
    });
    const event = value(
      await s.schedule.createEvent(
        manager,
        CreateEventRequest.parse({
          title: SECRET,
          startsAt: '2026-12-15T02:30:00.000Z',
          endsAt: '2026-12-15T04:00:00.000Z',
          visibility: 'class',
        }),
      ),
    );
    const { reminder } = value(
      await s.schedule.createReminder(member, {
        eventId: event.id,
        remindAt: '2026-12-15T01:30:00.000Z',
      }),
    );
    s.advanceTo('2026-12-15T01:30:00.000Z');
    const run = createReminderJobHandler(s.schedule);
    const job = {
      id: 'j',
      job_type: 't',
      dedupe_key: 'd',
      attempts: 1,
      payload: { reminderId: reminder.id },
    };
    await run(job);
    await run(job);

    const types = value(await n.notifications.list(member, { limit: 10 })).items.map((i) => i.type);
    expect([...types].sort()).toEqual(['event.created', 'event.reminder']);
    expect(value(await n.notifications.unreadCount(manager))).toEqual({ count: 0 });
    expect(JSON.stringify(n.repo.dump()).includes(SECRET)).toBe(false);
  });

  it('keeps grades and assignment details out of notifications', async () => {
    const n = createNotificationWorld();
    const s = createScheduleWorld();
    const student = n.member();
    registerNotificationHandlers(s.events, n.notifications, {
      ...nobody,
      learning: { assignmentAudience: () => Promise.resolve([student.userId]) },
    });
    await s.events.publish({
      type: 'grade.released',
      submissionVersionId: chatUuid(600) as never,
      studentId: student.userId,
    });
    await s.events.publish({
      type: 'assignment.published',
      assignmentId: chatUuid(601) as AssignmentId,
      academicYearId: chatUuid(602) as never,
      subjectId: chatUuid(603) as SubjectId,
      dueAt: '2026-12-20T00:00:00.000Z',
    });
    const items = value(await n.notifications.list(student, { limit: 10 })).items;
    expect(items.map((i) => Object.keys(i.payload))).toEqual([[], []]);
  });
});
