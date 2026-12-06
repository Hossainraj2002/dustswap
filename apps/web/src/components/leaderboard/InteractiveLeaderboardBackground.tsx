"use client";

export function InteractiveLeaderboardBackground() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden bg-[#F4EFE6] dark:bg-[#12110F]"
    >
      <div
        className="absolute inset-0 opacity-40 dark:opacity-20"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(197,187,174,0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(197,187,174,0.22) 1px, transparent 1px)",
          backgroundSize: "56px 56px",
        }}
      />
    </div>
  );
}
