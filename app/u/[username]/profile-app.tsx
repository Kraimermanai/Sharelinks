"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthPanel } from "../../auth-panel";
import { ProfileAvatar } from "../../profile-avatar";
import { SiteNav } from "../../site-nav";
import { useSession } from "../../use-session";
import {
  AVATAR_IDS,
  AVATAR_LABELS,
  type AvatarId,
} from "@/lib/avatars";
import { swedishError } from "@/lib/errors";
import { formatDate } from "@/lib/format-date";
import {
  listProfileLinks,
  loadPublicProfile,
  updateOwnProfile,
  type ProfileLink,
  type PublicProfile,
} from "@/lib/profile";
import { profilePath } from "@/lib/profile-path";
import { displayHost, safeExternalUrl } from "@/lib/safe-url";
import { tagLabel, visiblePredefinedTags } from "@/lib/tags";
import { getBrowserSupabaseClient } from "@/lib/supabase";
import {
  validateProfileForm,
  type ProfileFieldErrors,
} from "@/lib/validation";

export function ProfileApp({ username }: { username: string }) {
  const session = useSession();
  const router = useRouter();
  const signedIn = session.status === "signed-in";
  const userId = signedIn ? session.userId : null;
  const configured = session.status !== "unconfigured";

  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [links, setLinks] = useState<ProfileLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(false);

  const isOwner = Boolean(profile && userId && profile.id === userId);

  useEffect(() => {
    if (!getBrowserSupabaseClient()) {
      return;
    }
    let cancelled = false;

    async function run() {
      try {
        const loaded = await loadPublicProfile(username);
        if (cancelled) {
          return;
        }
        if (!loaded) {
          setProfile(null);
          setLinks([]);
          setMissing(true);
          setError(null);
          return;
        }
        const rows = await listProfileLinks(loaded.id);
        if (cancelled) {
          return;
        }
        setProfile(loaded);
        setLinks(rows);
        setMissing(false);
        setError(null);
      } catch (caught) {
        if (cancelled) {
          return;
        }
        setError(swedishError(caught, "Kunde inte hämta profilen. Försök igen."));
        setProfile(null);
        setLinks([]);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [reloadKey, username]);

  function reload() {
    setLoading(true);
    setError(null);
    setMissing(false);
    setReloadKey((value) => value + 1);
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex flex-col gap-4 border-b border-zinc-200 pb-6 dark:border-zinc-800 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-2">
          <SiteNav />
          <p className="text-sm">
            <Link href="/" className="underline-offset-2 hover:underline">
              Tillbaka till flödet
            </Link>
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">ShareLinks</h1>
          <p className="max-w-xl text-zinc-600 dark:text-zinc-400">
            Profiler visar visningsnamn, användarnamn, bio och offentliga
            länkar.
          </p>
        </div>
        <AuthPanel session={session} />
      </header>

      {session.status === "unconfigured" ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Lägg till Supabase-URL och anon-nyckel för att visa profilen.
        </p>
      ) : (
        <>
          {loading ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Laddar profil…
            </p>
          ) : null}

          {error ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
              <button
                type="button"
                onClick={() => reload()}
                className="w-fit rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
              >
                Försök igen
              </button>
            </div>
          ) : null}

          {missing ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Profilen finns inte.
            </p>
          ) : null}

          {profile && !loading ? (
            <section className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
              <div className="flex items-start gap-4">
                <ProfileAvatar avatar={profile.avatar} size="lg" />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <h2 className="break-words text-2xl font-medium">
                    {profile.display_name || profile.username}
                  </h2>
                  <p className="text-sm text-zinc-600 dark:text-zinc-400">
                    {profile.username}
                  </p>
                  {profile.bio ? (
                    <p className="whitespace-pre-wrap break-words text-sm leading-6">
                      {profile.bio}
                    </p>
                  ) : null}
                </div>
              </div>

              {isOwner && !editing ? (
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="w-fit rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
                >
                  Redigera profil
                </button>
              ) : null}

              {isOwner && editing ? (
                <ProfileEditForm
                  profile={profile}
                  onCancel={() => setEditing(false)}
                  onSaved={(saved) => {
                    setEditing(false);
                    setProfile(saved);
                    if (saved.username !== username) {
                      router.replace(profilePath(saved.username));
                    }
                  }}
                />
              ) : null}
            </section>
          ) : null}

          {profile && !loading ? (
            <section className="flex flex-col gap-4">
              <h2 className="text-lg font-medium">Offentliga länkar</h2>
              {links.length === 0 ? (
                <p className="text-sm text-zinc-600 dark:text-zinc-400">
                  Inga offentliga länkar ännu.
                </p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {links.map((link) => (
                    <ProfileLinkItem key={link.id} link={link} />
                  ))}
                </ul>
              )}
            </section>
          ) : null}
        </>
      )}

      {!configured ? null : session.status === "signed-out" ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Logga in för att redigera din egen profil.
        </p>
      ) : null}
    </div>
  );
}

function ProfileLinkItem({ link }: { link: ProfileLink }) {
  const href = safeExternalUrl(link.url);
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="break-words text-lg font-medium underline-offset-2 hover:underline"
        >
          {link.title}
        </a>
      ) : (
        <p className="break-words text-lg font-medium">{link.title}</p>
      )}
      <p className="break-all text-sm text-zinc-600 dark:text-zinc-400">
        {href ? displayHost(href) : link.url}
      </p>
      {link.description ? (
        <p className="whitespace-pre-wrap break-words text-sm leading-6">
          {link.description}
        </p>
      ) : null}
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {link.score} poäng · {formatDate(link.created_at)}
      </p>
      <p className="text-sm">
        <Link
          href={`/links/${link.id}`}
          className="underline-offset-2 hover:underline"
        >
          Visa länk och kommentarer
        </Link>
      </p>
      {visiblePredefinedTags(link.tags).length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {visiblePredefinedTags(link.tags).map((item) => (
            <span
              key={item.slug}
              className="min-h-8 rounded-full border border-zinc-300 px-3 py-1 text-xs dark:border-zinc-700"
            >
              {tagLabel(item.slug)}
            </span>
          ))}
        </div>
      ) : null}
    </li>
  );
}

function ProfileEditForm({
  profile,
  onCancel,
  onSaved,
}: {
  profile: PublicProfile;
  onCancel: () => void;
  onSaved: (profile: PublicProfile) => void;
}) {
  const [username, setUsername] = useState(profile.username);
  const [displayName, setDisplayName] = useState(profile.display_name);
  const [bio, setBio] = useState(profile.bio);
  const [avatar, setAvatar] = useState<AvatarId>(profile.avatar);
  const [errors, setErrors] = useState<ProfileFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = validateProfileForm({
      username,
      display_name: displayName,
      bio,
      avatar,
    });
    setErrors(result.errors);
    setFormError(null);
    setSuccess(null);
    if (!result.values) {
      return;
    }

    setPending(true);
    try {
      const saved = await updateOwnProfile(profile.id, {
        username: result.values.username,
        display_name: result.values.display_name,
        bio: result.values.bio,
        avatar: result.values.avatar as AvatarId,
      });
      setSuccess("Profilen sparades.");
      onSaved(saved);
    } catch (caught) {
      setFormError(
        swedishError(caught, "Kunde inte spara profilen. Kontrollera fälten."),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void onSubmit(event)}
      className="flex flex-col gap-3 border-t border-zinc-200 pt-4 dark:border-zinc-800"
    >
      <label className="flex flex-col gap-1 text-sm">
        Användarnamn
        <input
          type="text"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
        />
        {errors.username ? (
          <span className="text-red-700 dark:text-red-400">{errors.username}</span>
        ) : null}
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Visningsnamn
        <input
          type="text"
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
          className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
        />
        {errors.display_name ? (
          <span className="text-red-700 dark:text-red-400">
            {errors.display_name}
          </span>
        ) : null}
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Bio
        <textarea
          value={bio}
          onChange={(event) => setBio(event.target.value)}
          rows={3}
          className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
        />
        {errors.bio ? (
          <span className="text-red-700 dark:text-red-400">{errors.bio}</span>
        ) : null}
      </label>
      <fieldset className="flex flex-col gap-2 text-sm">
        <legend>Avatar</legend>
        <div className="flex flex-wrap gap-2">
          {AVATAR_IDS.map((id) => (
            <label
              key={id}
              className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 ${
                avatar === id
                  ? "border-zinc-900 dark:border-zinc-100"
                  : "border-zinc-300 dark:border-zinc-700"
              }`}
            >
              <input
                type="radio"
                name="avatar"
                value={id}
                checked={avatar === id}
                onChange={() => setAvatar(id)}
              />
              <ProfileAvatar avatar={id} size="sm" />
              {AVATAR_LABELS[id]}
            </label>
          ))}
        </div>
        {errors.avatar ? (
          <span className="text-red-700 dark:text-red-400">{errors.avatar}</span>
        ) : null}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={pending}
          className="w-fit rounded-md bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {pending ? "Sparar…" : "Spara profil"}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={onCancel}
          className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
        >
          Avbryt
        </button>
      </div>
      {formError ? (
        <p className="text-sm text-red-700 dark:text-red-400">{formError}</p>
      ) : null}
      {success ? (
        <p className="text-sm text-zinc-700 dark:text-zinc-300">{success}</p>
      ) : null}
    </form>
  );
}
