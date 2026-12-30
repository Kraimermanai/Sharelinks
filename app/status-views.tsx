export function FeedSkeleton({ label = "Laddar länkar…" }: { label?: string }) {
  return (
    <div className="flex flex-col gap-4" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className="sl-card flex flex-col gap-3 p-4">
          <div className="sl-skeleton h-4 w-32" />
          <div className="sl-skeleton h-6 w-3/4" />
          <div className="sl-skeleton h-4 w-full" />
          <div className="sl-skeleton h-4 w-2/3" />
        </div>
      ))}
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-4" role="status" aria-live="polite">
      <span className="sr-only">Laddar länk…</span>
      <div className="sl-card flex flex-col gap-3 p-4">
        <div className="sl-skeleton h-4 w-40" />
        <div className="sl-skeleton h-8 w-4/5" />
        <div className="sl-skeleton h-4 w-full" />
        <div className="sl-skeleton h-20 w-full" />
      </div>
    </div>
  );
}

export function ProfileSkeleton() {
  return (
    <div className="flex flex-col gap-4" role="status" aria-live="polite">
      <span className="sr-only">Laddar profil…</span>
      <div className="sl-card flex items-start gap-4 p-4">
        <div className="sl-skeleton h-16 w-16 rounded-full" />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="sl-skeleton h-6 w-40" />
          <div className="sl-skeleton h-4 w-24" />
          <div className="sl-skeleton h-4 w-full" />
        </div>
      </div>
    </div>
  );
}

export function EmptyView({
  title,
  children,
}: {
  title: string;
  children?: string;
}) {
  return (
    <div className="sl-card flex flex-col gap-2 p-6 text-center">
      <p className="text-lg font-semibold">{title}</p>
      {children ? <p className="text-sm sl-muted">{children}</p> : null}
    </div>
  );
}

export function ErrorView({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="sl-card flex flex-col gap-3 p-4" role="alert">
      <p className="sl-error">{message}</p>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="sl-btn w-fit">
          Försök igen
        </button>
      ) : null}
    </div>
  );
}
