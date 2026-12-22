import { Composition, Still } from "remotion";
import { DURATION, Explainer, FPS } from "./Explainer.tsx";
import { SocialCard } from "./SocialCard.tsx";

export const Root = () => (
  <>
    <Composition id="Explainer" component={Explainer} width={1920} height={1080} fps={FPS} durationInFrames={DURATION} />
    <Still id="SocialCard" component={SocialCard} width={1280} height={640} />
  </>
);
