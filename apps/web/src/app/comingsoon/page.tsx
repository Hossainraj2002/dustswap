import Link from "next/link";
import { DustSweepIcon, QuestsIcon, SwapIcon } from "@/components/NavIcons";

const statusCards = [
  {
    title: "Still under build",
    description:
      "Dust Sweep needs a bit more polish before launch so the first version feels clear and reliable.",
  },
];

export default function ComingSoonPage() {
  return (
    <main
      className="theme-page relative overflow-hidden bg-[#F4EFE6] px-4 py-8 sm:px-6 lg:px-10 dark:bg-[#12110F]"
      style={{ minHeight: "100dvh" }}
    >
      <div
        className="mx-auto flex max-w-5xl items-center justify-center"
        style={{ minHeight: "calc(100dvh - 6rem)" }}
      >
        <section className="relative w-full overflow-hidden rounded-[28px] border border-[#DDD5C7] bg-[#FCFBF8] p-8 shadow-[0_3px_0_#DDD5C7,0_20px_50px_rgba(22,21,19,0.06)] sm:p-12 dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none">
          <div className="relative grid gap-10 lg:grid-cols-[1.2fr_0.8fr] lg:items-center">
            <div className="space-y-6">
              <span className="inline-flex items-center rounded-full border border-[#C9D6FF] bg-[#E8EEFF] px-4 py-1.5 text-xs font-bold uppercase tracking-[0.18em] text-[#1B4BFF] dark:border-[#4F7BFF]/35 dark:bg-[#172554]/55 dark:text-[#7FA2FF]">
                Coming Soon
              </span>

              <div className="space-y-5">
                <span className="flex h-16 w-16 items-center justify-center rounded-[20px] border border-[#C9D6FF] bg-[#E8EEFF] text-[#1B4BFF] dark:border-[#4F7BFF]/35 dark:bg-[#172554]/55 dark:text-[#7FA2FF]">
                  <DustSweepIcon className="h-8 w-8" aria-hidden="true" />
                </span>

                <div className="space-y-4">
                  <h1 className="font-editorial text-4xl font-medium tracking-[-0.025em] text-[#161513] sm:text-5xl dark:text-[#F4EFE6]">
                    Dust Sweep is still under build.
                  </h1>

                  <p className="max-w-2xl text-base leading-7 text-[#57524A] sm:text-lg sm:leading-8 dark:text-[#BFB8AC]">
                    This feature is coming soon. We are keeping the live launch focused,
                    and Dust Sweep will come back once the experience is ready.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-3">
                <Link
                  href="/swap"
                  className="inline-flex items-center gap-2 rounded-[14px] bg-[#1B4BFF] px-5 py-3 text-sm font-semibold text-white shadow-[0_2px_0_#102A7A] transition hover:-translate-y-0.5 hover:bg-[#153ED9] dark:bg-[#4F7BFF] dark:hover:bg-[#648BFF]"
                >
                  <SwapIcon className="h-4 w-4" aria-hidden="true" />
                  Open Swap
                </Link>

                <Link
                  href="/quests"
                  className="inline-flex items-center gap-2 rounded-[14px] border border-[#DDD5C7] bg-[#EFE9DC] px-5 py-3 text-sm font-semibold text-[#161513] transition hover:border-[#1B4BFF] hover:text-[#1B4BFF] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#F4EFE6]"
                >
                  <QuestsIcon className="h-4 w-4" aria-hidden="true" />
                  Explore Quests
                </Link>
              </div>
            </div>

            <div className="rounded-[22px] border border-[#DDD5C7] bg-[#F4EFE6] p-6 dark:border-[#2E2A24] dark:bg-[#23201B]">
              <p className="text-xs font-bold uppercase tracking-[0.22em] text-[#7C756B] dark:text-[#8D8579]">
                Status Update
              </p>

              <div className="mt-5 space-y-4">
                {statusCards.map((card) => (
                  <article
                    key={card.title}
                    className="rounded-[16px] border border-[#DDD5C7] bg-[#FCFBF8] p-4 dark:border-[#2E2A24] dark:bg-[#1A1815]"
                  >
                    <h2 className="text-base font-semibold text-[#161513] dark:text-[#F4EFE6]">{card.title}</h2>
                    <p className="mt-2 text-sm leading-6 text-[#57524A] dark:text-[#BFB8AC]">{card.description}</p>
                  </article>
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
