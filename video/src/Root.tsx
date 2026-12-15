import { Composition } from "remotion";
import { DURATION, Explainer, FPS } from "./Explainer.tsx";

export const Root = () => (
  <Composition id="Explainer" component={Explainer} width={1920} height={1080} fps={FPS} durationInFrames={DURATION} />
);
