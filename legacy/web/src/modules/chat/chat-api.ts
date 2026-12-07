import type { ChatChannelSummary, ChatMessage, ChatUserLite } from './chat-types';
import { readChatServers, DEFAULT_SERVER_ID } from './chat-config';
import {
  buildCacheNamespace,
  dataService,
  generateEntityUuid,
  resolveCanonicalEntityId,
} from '../../services/dataService';
import { usersApi, employeesApi, collectionsApi, type EnterpriseEmployee } from '../../api/endpoints';

type ChatApiError = { code?: string; message?: string };
type ChatApiResponse<T> = { success: boolean; data: T; error?: ChatApiError };

const CHAT_DMS_STORAGE_PREFIX = 'kiyovn.chat.dms.v2';
const LEGACY_CHAT_MESSAGES_KEY = 'kiyovn.chat.messages.v2';

let cachedUsers: Record<string, ChatUserLite> = {};
const channelMessagesCache = new Map<string, ChatMessage[]>();

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('kiyovn:session-cleared', () => {
    cachedUsers = {};
    channelMessagesCache.clear();
  });
}

const readCurrentAuthUser = (): { id: string; email?: string; name?: string; role?: string; employeeCode?: string } | null => {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem('minepanel_user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && parsed.id ? parsed : null;
  } catch {
    return null;
  }
};

const getScopedDmStorageKey = (): string | null => {
  const ns = buildCacheNamespace(readCurrentAuthUser());
  return ns ? `${CHAT_DMS_STORAGE_PREFIX}.${ns}` : null;
};

const purgeLegacyGlobalChatStorage = (): void => {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
  try {
    window.localStorage.removeItem(LEGACY_CHAT_MESSAGES_KEY);
    window.localStorage.removeItem(CHAT_DMS_STORAGE_PREFIX);
  } catch {}
};

const resolveCurrentChatUser = (): ChatUserLite => {
  const authUser = readCurrentAuthUser();
  const profile = dataService.getEmployeeProfile();
  const canonicalUserId = String(authUser?.id || profile?.id || profile?.code || '').trim();
  return {
    id: canonicalUserId || 'anonymous',
    email: authUser?.email || profile?.email || '',
    profile: {
      fullName: authUser?.name || profile?.name || 'Người dùng',
      avatarUrl: profile?.avatar || '',
      title: profile?.title || (authUser?.role === 'ADMIN' ? 'Quản trị viên' : 'Nhân sự'),
    },
    employee: {
      title: profile?.title || 'Nhân sự',
      department: { name: profile?.department || 'Doanh nghiệp' },
      branch: { name: profile?.unit || 'Trụ sở' },
    },
  };
};

export async function getRealChatUsers(): Promise<Record<string, ChatUserLite>> {
  if (Object.keys(cachedUsers).length > 0) return cachedUsers;
  try {
    const [empRes, userRes] = await Promise.allSettled([
      employeesApi.getAll(),
      usersApi.getAll(),
    ]);

    const result: Record<string, ChatUserLite> = {};

    if (empRes.status === 'fulfilled' && empRes.value.data?.data) {
      empRes.value.data.data.forEach((e: EnterpriseEmployee) => {
        const id = resolveCanonicalEntityId(e) || e.employeeCode || e.code;
        if (!id) return;
        result[id] = {
          id,
          email: e.email,
          profile: {
            fullName: e.name || e.fullName,
            avatarUrl: e.avatar || '',
            title: e.position || 'Nhân sự',
          },
          employee: {
            title: e.position || 'Nhân sự',
            department: { name: e.department || 'Doanh nghiệp' },
            branch: { name: 'Trụ sở' },
          },
        };
      });
    }

    if (userRes.status === 'fulfilled' && userRes.value.data?.users) {
      userRes.value.data.users.forEach((u: any) => {
        const id = resolveCanonicalEntityId(u) || u.employeeCode;
        if (id && !result[id]) {
          result[id] = {
            id,
            email: u.email,
            profile: {
              fullName: u.name || u.fullName,
              avatarUrl: '',
              title: u.role === 'ADMIN' ? 'Quản trị viên' : 'Nhân sự',
            },
            employee: {
              title: u.role === 'ADMIN' ? 'Quản trị viên' : 'Nhân sự',
              department: { name: u.department || 'Ban Điều Hành' },
              branch: { name: 'Trụ sở' },
            },
          };
        }
      });
    }

    cachedUsers = result;
    return result;
  } catch {
    return cachedUsers;
  }
}

async function fetchAllServerChatMessages(): Promise<ChatMessage[]> {
  purgeLegacyGlobalChatStorage();
  const rows: ChatMessage[] = [];
  let page = 1;
  let totalPages = 1;
  do {
    const res = await collectionsApi.get<ChatMessage>('chat_messages', {
      page,
      limit: 500,
      sort: 'createdAt',
      order: 'asc',
    });
    if (!Array.isArray(res.data?.data)) {
      throw new Error('Máy chủ trả về danh sách tin nhắn không hợp lệ.');
    }
    rows.push(...res.data.data);
    totalPages = Number(res.data.pagination?.totalPages) || 0;
    page += 1;
  } while (page <= totalPages);
  return rows;
}

export async function fetchChatChannels(): Promise<ChatApiResponse<ChatChannelSummary[]>> {
  const servers = readChatServers();
  const currentServer = servers.find((s) => s.id === DEFAULT_SERVER_ID) || servers[0];
  const channels: ChatChannelSummary[] = (currentServer?.channels || []).map((ch) => ({
    id: ch.id,
    companyId: 'kiyovn',
    type: (ch.kind === 'VOICE' ? 'PRIVATE' : 'COMPANY') as any,
    visibility: 'PUBLIC',
    name: ch.name,
    description: ch.topic || null,
    icon: null,
    status: 'ACTIVE',
    createdById: 'system',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    membership: { role: 'MEMBER', isPinned: false, lastReadAt: null },
    unreadCount: 0,
    lastMessage: null,
  }));
  return { success: true, data: channels };
}

export async function fetchChatServers(): Promise<ChatApiResponse<any[]>> {
  const servers = readChatServers();
  return { success: true, data: servers };
}

export async function fetchServerChannels(serverId: string): Promise<ChatApiResponse<any[]>> {
  const servers = readChatServers();
  const found = servers.find((s) => s.id === serverId);
  const channels = found ? found.channels.map((c) => ({ ...c, server_id: serverId })) : [];
  return { success: true, data: channels };
}

export async function fetchChatMessages(
  channelId: string,
  options?: { cursor?: string | null; limit?: number }
): Promise<ChatApiResponse<ChatMessage[]>> {
  try {
    const rows = await fetchAllServerChatMessages();
    const list = rows
      .filter((m) => m && m.channelId === channelId && !m.deletedAt)
      .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
    channelMessagesCache.set(channelId, list);
    const limit = options?.limit && options.limit > 0 ? options.limit : list.length;
    const sliced = limit < list.length ? list.slice(-limit) : list;
    return { success: true, data: sliced };
  } catch (error: any) {
    return {
      success: false,
      data: [],
      error: { message: error?.response?.data?.message || error?.message || 'Không tải được tin nhắn từ máy chủ.' },
    };
  }
}

export const fetchChannelMessages = fetchChatMessages;

export async function sendChatMessage(
  channelId: string,
  payloadOrContent: string | { content: string; replyToId?: string | null; attachments?: any[] },
  attachments?: any[],
  replyToId?: string | null
): Promise<ChatApiResponse<ChatMessage>> {
  purgeLegacyGlobalChatStorage();
  const currentUser = resolveCurrentChatUser();
  const content = typeof payloadOrContent === 'string' ? payloadOrContent : payloadOrContent.content;
  const finalReplyToId = typeof payloadOrContent === 'object' ? payloadOrContent.replyToId : replyToId;
  const finalAttachments = typeof payloadOrContent === 'object' ? payloadOrContent.attachments : attachments;
  const nowIso = new Date().toISOString();
  const recordKey = generateEntityUuid();

  const newMsg: ChatMessage & { key: string } = {
    key: recordKey,
    id: recordKey,
    channelId,
    userId: currentUser.id,
    content,
    replyToId: finalReplyToId || null,
    attachments: finalAttachments || [],
    editedAt: null,
    recalledAt: null,
    deletedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    user: currentUser,
    reactions: [],
  };

  try {
    const response = await collectionsApi.create<ChatMessage>('chat_messages', newMsg);
    const saved = response.data?.record;
    if (!saved || typeof saved !== 'object') {
      return {
        success: false,
        data: newMsg,
        error: { message: 'Máy chủ không xác nhận tin nhắn đã gửi.' },
      };
    }
    const canonicalId = resolveCanonicalEntityId(saved) || recordKey;
    const confirmed: ChatMessage = { ...saved, id: canonicalId };
    const existing = channelMessagesCache.get(channelId) || [];
    channelMessagesCache.set(channelId, [
      ...existing.filter((item) => item.id !== canonicalId),
      confirmed,
    ]);
    return { success: true, data: confirmed };
  } catch (error: any) {
    return {
      success: false,
      data: newMsg,
      error: { message: error?.response?.data?.message || error?.message || 'Không gửi được tin nhắn lên máy chủ.' },
    };
  }
}

export async function toggleMessageReaction(
  channelIdOrMessageId: string,
  messageIdOrEmoji: string,
  optionalEmoji?: string
): Promise<ChatApiResponse<ChatMessage | null>> {
  const currentUser = resolveCurrentChatUser();
  const currentUserId = currentUser.id;
  const targetMessageId = optionalEmoji ? messageIdOrEmoji : channelIdOrMessageId;
  const targetEmoji = optionalEmoji || messageIdOrEmoji;

  try {
    let targetMsg: (ChatMessage & { key?: string }) | undefined;
    for (const list of channelMessagesCache.values()) {
      const found = list.find((m) => m.id === targetMessageId || (m as any).key === targetMessageId);
      if (found) {
        targetMsg = found;
        break;
      }
    }
    if (!targetMsg) {
      const allRows = await fetchAllServerChatMessages();
      targetMsg = allRows.find((m) => m.id === targetMessageId || (m as any).key === targetMessageId);
    }
    if (!targetMsg) {
      return {
        success: false,
        data: null,
        error: { message: 'Không tìm thấy tin nhắn cần cập nhật cảm xúc.' },
      };
    }

    const nextReactions = [...(targetMsg.reactions || [])];
    const idx = nextReactions.findIndex((r) => r.userId === currentUserId && r.emoji === targetEmoji);
    if (idx >= 0) {
      nextReactions.splice(idx, 1);
    } else {
      nextReactions.push({
        id: generateEntityUuid(),
        messageId: targetMsg.id,
        userId: currentUserId,
        emoji: targetEmoji,
        createdAt: new Date().toISOString(),
      });
    }

    const targetRecordKey = String(targetMsg.key || targetMsg.id);
    const response = await collectionsApi.update<ChatMessage>('chat_messages', targetRecordKey, {
      reactions: nextReactions,
      updatedAt: new Date().toISOString(),
    });
    const saved = response.data?.record;
    if (!saved || typeof saved !== 'object') {
      return {
        success: false,
        data: null,
        error: { message: 'Máy chủ không xác nhận cập nhật cảm xúc.' },
      };
    }
    const chList = channelMessagesCache.get(saved.channelId || targetMsg.channelId) || [];
    channelMessagesCache.set(
      saved.channelId || targetMsg.channelId,
      chList.map((m) => (m.id === targetMsg!.id || (m as any).key === targetRecordKey ? saved : m))
    );
    return { success: true, data: saved };
  } catch (error: any) {
    return {
      success: false,
      data: null,
      error: { message: error?.response?.data?.message || error?.message || 'Không thể cập nhật cảm xúc.' },
    };
  }
}

export async function fetchDirectMessages(): Promise<ChatApiResponse<any[]>> {
  purgeLegacyGlobalChatStorage();
  const storageKey = getScopedDmStorageKey();
  if (!storageKey) return { success: true, data: [] };
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { success: true, data: Array.isArray(parsed) ? parsed : [] };
    }
  } catch {}
  return { success: true, data: [] };
}

export async function fetchChannelMembers(_channelId: string): Promise<ChatApiResponse<any[]>> {
  const realUsers = await getRealChatUsers();
  const members = Object.values(realUsers).map((u) => ({
    id: u.id,
    name: u.profile?.fullName || u.email,
    username: u.email.split('@')[0],
    roleGroup: u.employee?.department?.name || 'THÀNH VIÊN',
    presence: 'online',
    status: u.profile?.title || 'Sẵn sàng trao đổi',
    color: '#009688',
    avatarUrl: u.profile?.avatarUrl || '',
    badges: [],
    roles: [u.profile?.title || 'Nhân sự'],
    bio: '',
  }));
  return { success: true, data: members };
}

export async function searchUsers(query: string): Promise<ChatApiResponse<any[]>> {
  const realUsers = await getRealChatUsers();
  const q = query.toLowerCase().trim();
  const all = Object.values(realUsers).filter(
    (u) =>
      (u.profile?.fullName || '').toLowerCase().includes(q) ||
      (u.email || '').toLowerCase().includes(q) ||
      (u.id || '').toLowerCase().includes(q)
  );
  return { success: true, data: all };
}

export async function openDirectMessage(userIds: string[]): Promise<ChatApiResponse<any>> {
  const realUsers = await getRealChatUsers();
  const targetId = userIds[0] || '';
  const targetUser = realUsers[targetId] || {
    id: targetId,
    email: '',
    profile: { fullName: targetId, avatarUrl: '', title: '' },
  };
  const dmObj = {
    id: `dm-${targetId}`,
    name: targetUser.profile?.fullName || targetUser.email || targetId,
    user: targetUser,
    unreadCount: 0,
    lastMessage: null,
  };
  const storageKey = getScopedDmStorageKey();
  if (storageKey) {
    try {
      const dms = (await fetchDirectMessages()).data || [];
      if (!dms.some((d) => d.id === dmObj.id)) {
        localStorage.setItem(storageKey, JSON.stringify([dmObj, ...dms]));
      }
    } catch {}
  }
  return { success: true, data: dmObj };
}

export async function startDm(payload: { userIds: string[]; name?: string | null }): Promise<ChatApiResponse<any>> {
  return openDirectMessage(payload.userIds);
}

export async function markChatRead(_channelId: string): Promise<{ success: boolean }> {
  return { success: true };
}

export async function joinChatChannel(_channelId: string): Promise<{ success: boolean }> {
  return { success: true };
}

export async function leaveChatChannel(_channelId: string): Promise<{ success: boolean }> {
  return { success: true };
}

export async function fetchChatServerConfig(): Promise<ChatApiResponse<any>> {
  return { success: true, data: readChatServers() };
}

export async function saveChatServerConfig(_config: any): Promise<{ success: boolean }> {
  return { success: true };
}

export async function adminFetchChannels(): Promise<ChatApiResponse<any[]>> {
  const res = await fetchChatChannels();
  return { success: true, data: res.data };
}

export async function adminCreateChannel(payload: any): Promise<ChatApiResponse<any>> {
  return { success: true, data: payload };
}

export async function adminAddChannelMembers(_channelId: string, _userIds: string[]): Promise<{ success: boolean }> {
  return { success: true };
}

export async function adminRemoveChannelMember(_channelId: string, _userId: string): Promise<{ success: boolean }> {
  return { success: true };
}

export async function lazyCreateChannel(name: string): Promise<ChatApiResponse<any>> {
  return { success: true, data: { id: `ch-${generateEntityUuid()}`, name } };
}

export async function fetchTikTokInfo(url: string): Promise<ChatApiResponse<any>> {
  return { success: true, data: { title: 'TikTok Video', url } };
}
