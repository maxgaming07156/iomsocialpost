import { NextResponse } from "next/server";
import { getBufferConnectionStatus } from "@/lib/bufferClient";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const status = await getBufferConnectionStatus();
    return NextResponse.json(status, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to check Buffer connection status";
    return NextResponse.json(
      {
        configured: false,
        status: "CONNECTION_ERROR",
        organizations: [],
        instagramChannel: null,
        tiktokChannel: null,
        allChannels: [],
        checkedAt: new Date().toISOString(),
        error: message,
      },
      { status: 500 }
    );
  }
}
