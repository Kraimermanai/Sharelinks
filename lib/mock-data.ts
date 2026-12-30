import type { LinkComment } from "./comments";
import type { ProfileName } from "./feed-data";
import type { GroupMember, ShareGroup } from "./groups";
import type { ListedLink } from "./links";
import type { PublicProfile } from "./profile";

export const MOCK_USER_ID = "11111111-1111-4111-8111-111111111111";
export const MOCK_OTHER_ID = "22222222-2222-4222-8222-222222222222";
export const MOCK_GROUP_ID = "33333333-3333-4333-8333-333333333333";
export const MOCK_MEMBER_GROUP_ID = "44444444-4444-4444-8444-444444444444";
export const MOCK_INVITE_TOKEN = "mockInviteTokenForScreenshotsOnly12";

export const MOCK_PROFILES: Record<string, PublicProfile> = {
  [MOCK_USER_ID]: {
    id: MOCK_USER_ID,
    username: "ada",
    display_name: "Ada Lovelace",
    bio: "Delar länkar om matematik, maskiner och tydliga förklaringar.",
    avatar: "owl",
  },
  [MOCK_OTHER_ID]: {
    id: MOCK_OTHER_ID,
    username: "linnea",
    display_name: "Linnea Berg",
    bio: "Skriver om design, nyheter och verktyg.",
    avatar: "fox",
  },
};

export const MOCK_PROFILE_NAMES: Record<string, ProfileName> = {
  [MOCK_USER_ID]: { username: "ada", display_name: "Ada Lovelace" },
  [MOCK_OTHER_ID]: { username: "linnea", display_name: "Linnea Berg" },
};

const hoursAgo = (hours: number) =>
  new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

export const MOCK_LINKS: ListedLink[] = [
  {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
    owner: MOCK_OTHER_ID,
    url: "https://sv.wikipedia.org/wiki/Tillg%C3%A4nglighet",
    title: "Tillgänglighet på webben",
    description:
      "En genomgång av hur kontrast, tangentbord och skärmläsare gör sajter användbara för fler.",
    score: 12,
    created_at: hoursAgo(2),
    tags: ["design-ux", "artikel"],
    total_count: 5,
    preview_title: "Tillgänglighet på webben",
    preview_description:
      "Hur kontrast, tangentbord och skärmläsare gör sajter användbara för fler.",
    preview_image_url: "https://example.com/preview.png",
    preview_site_name: "Wikipedia",
    preview_fetched_at: hoursAgo(2),
  },
  {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
    owner: MOCK_USER_ID,
    url: "https://developer.mozilla.org/sv-SE/docs/Web/CSS",
    title: "CSS-referens på MDN",
    description:
      "Samlad dokumentation för layout, färg och typografi när du bygger ett mörkt gränssnitt.",
    score: 8,
    created_at: hoursAgo(6),
    tags: ["utveckling", "guide-tutorial", "verktyg"],
    total_count: 5,
  },
  {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
    owner: MOCK_OTHER_ID,
    url: "https://www.wikipedia.org/",
    title: "Wikipedia som startpunkt",
    description: "Snabb väg in till källor när du vill faktagranska en nyhet.",
    score: 3,
    created_at: hoursAgo(26),
    tags: ["nyheter", "verktyg"],
    total_count: 5,
  },
  {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4",
    owner: MOCK_USER_ID,
    url: "https://github.com/",
    title: "GitHub för öppna projekt",
    description: "Hitta kod, ärenden och diskussioner kring verktyg du redan använder.",
    score: 5,
    created_at: hoursAgo(50),
    tags: ["tech-it", "diskussion"],
    total_count: 5,
  },
  {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5",
    owner: MOCK_OTHER_ID,
    url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    title: "Exempelvideo om tillgänglighet",
    description: "En kort film som bara spelas upp efter klick.",
    score: 7,
    created_at: hoursAgo(8),
    tags: ["design-ux", "video"],
    total_count: 5,
    preview_title: "Exempelvideo om tillgänglighet",
    preview_description: "En kort film som bara spelas upp efter klick.",
    preview_image_url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    preview_site_name: "YouTube",
    preview_fetched_at: hoursAgo(8),
  },
];

export const MOCK_GROUP_LINKS: ListedLink[] = [
  {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
    owner: MOCK_USER_ID,
    url: "https://example.com/gruppanteckning",
    title: "Anteckningar från gruppmötet",
    description: "Sammanfattning som bara medlemmar ska se.",
    score: 2,
    created_at: hoursAgo(4),
    tags: ["produktivitet", "artikel"],
    total_count: 1,
    group_id: MOCK_GROUP_ID,
    preview_title: "Anteckningar från gruppmötet",
    preview_description: "Sammanfattning som bara medlemmar ska se.",
    preview_image_url: "https://example.com/group-preview.png",
    preview_site_name: "Gruppen",
    preview_fetched_at: hoursAgo(4),
  },
];

export const MOCK_COMMENTS: Record<string, LinkComment[]> = {
  [MOCK_LINKS[0].id]: [
    {
      id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1",
      user_id: MOCK_USER_ID,
      link_id: MOCK_LINKS[0].id,
      body: "Bra påminnelse om att limegrönt måste ha tillräcklig kontrast.",
      created_at: hoursAgo(1),
      hidden_at: null,
    },
    {
      id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc2",
      user_id: MOCK_OTHER_ID,
      link_id: MOCK_LINKS[0].id,
      body: "Jag sparar den här till nästa designgenomgång.",
      created_at: hoursAgo(0.4),
      hidden_at: null,
    },
  ],
};

export const MOCK_GROUPS: ShareGroup[] = [
  {
    id: MOCK_GROUP_ID,
    name: "Designlabbet",
    owner: MOCK_USER_ID,
    created_at: hoursAgo(80),
  },
  {
    id: MOCK_MEMBER_GROUP_ID,
    name: "Läsgruppen",
    owner: MOCK_OTHER_ID,
    created_at: hoursAgo(40),
  },
];

export const MOCK_MEMBERS: GroupMember[] = [
  {
    user_id: MOCK_USER_ID,
    username: "ada",
    display_name: "Ada Lovelace",
  },
  {
    user_id: MOCK_OTHER_ID,
    username: "linnea",
    display_name: "Linnea Berg",
  },
];

export const MOCK_BOOKMARK_IDS = new Set([MOCK_LINKS[1].id]);
export const MOCK_SEEN_IDS = new Set([MOCK_LINKS[2].id]);
export const MOCK_VOTES: Record<string, 1 | -1> = {
  [MOCK_LINKS[0].id]: 1,
};
