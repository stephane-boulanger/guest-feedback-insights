// The card shown when the demo or the repository is shared: the opening scene's background, with a title of its own.
//
//   npm run social (from video/) writes console/public/media/social-preview.png

import { AbsoluteFill, Freeze } from "remotion";
import { Cards3D } from "./Cards3D.tsx";
import { C, FONT } from "./theme.ts";

export const SocialCard = () => (
  <AbsoluteFill style={{ background: C.page, overflow: "hidden", fontFamily: FONT, color: C.ink }}>
    {/* The scene is drawn for 1920 x 1080: scaled to the card's width and centred. */}
    <div style={{ position: "absolute", width: 1920, height: 1080, top: -40, left: 0, transform: "scale(0.66667)", transformOrigin: "0 0" }}>
      <Freeze frame={90}>
        <Cards3D sort={0} />
      </Freeze>
    </div>
    <AbsoluteFill style={{ background: "radial-gradient(ellipse 62% 62% at 50% 50%, rgba(11,11,11,0.95) 45%, rgba(11,11,11,0) 100%)" }} />
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", textAlign: "center" }}>
      <div style={{ font: `600 28px ${FONT}`, color: C.accent }}>Guest Feedback Insights</div>
      <div style={{ font: `700 62px/1.12 ${FONT}`, letterSpacing: -1.2, marginTop: 18 }}>
        An AI agent answers.
        <br />
        Code checks its evidence.
      </div>
      <div style={{ display: "flex", gap: 14, marginTop: 34 }}>
        {["Claude API", "MCP", "Evals", "TypeScript"].map((t) => (
          <span key={t} style={{ font: `600 24px ${FONT}`, padding: "8px 20px", borderRadius: 999, background: C.raised, border: `1px solid ${C.hairline}` }}>
            {t}
          </span>
        ))}
      </div>
      <div style={{ font: `400 22px ${FONT}`, color: C.ink2, marginTop: 30 }}>Built on hotel reviews. All data is fictional.</div>
    </AbsoluteFill>
  </AbsoluteFill>
);
