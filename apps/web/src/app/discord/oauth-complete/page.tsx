"use client";

import { useEffect, useState } from "react";

type DiscordOAuthMessage = {
  type: "dustswap:discord-oauth";
  success: boolean;
  error: string | null;
  username: string | null;
};

export default function DiscordOAuthCompletePage() {
  const [message, setMessage] = useState("Finishing Discord connection...");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const success = params.get("discord_linked") === "1";
    const error = params.get("discord_error");
    const username = params.get("discord_username");
    const payload: DiscordOAuthMessage = {
      type: "dustswap:discord-oauth",
      success,
      error,
      username,
    };

    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(payload, window.location.origin);
      setMessage(success ? "Discord connected. You can close this window." : "Discord connection failed. You can close this window.");
      window.setTimeout(() => window.close(), 600);
      return;
    }

    const fallbackUrl = new URL("/quests", window.location.origin);
    fallbackUrl.searchParams.set("discord_linked", success ? "1" : "0");
    if (error) {
      fallbackUrl.searchParams.set("discord_error", error);
    }
    if (username) {
      fallbackUrl.searchParams.set("discord_username", username);
    }

    window.location.replace(fallbackUrl.toString());
  }, []);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#F4EFE6] px-6 text-center dark:bg-[#12110F]">
      <div className="max-w-sm rounded-[20px] border border-[#DDD5C7] bg-[#FCFBF8] px-6 py-5 shadow-[0_2px_0_#DDD5C7] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none">
        <p className="text-sm font-semibold text-[#161513] dark:text-[#F4EFE6]">{message}</p>
      </div>
    </main>
  );
}
