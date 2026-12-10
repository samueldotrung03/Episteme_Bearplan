// A calmer toast: the same motion as the kit's, about half as strong. The toast itself keeps its size.
// ARRIVE and GATHER are the kit's own tuning objects, read each time a toast arrives; they are set
// here, once, so no kit file changes. In this app only the toaster uses GATHER (Sweep is not used).
import { GATHER } from "@/components/liquid-glass/glass-gather";
import { ARRIVE } from "@/components/liquid-glass/glass-toast";

// The toast grows from 90% of its size instead of 80%, with a narrower soft ring around it (40 px before).
Object.assign(ARRIVE, { from: 0.9, haze: 20 });

// The page leans in half as far, over a smaller area, and the ripple that runs out is half as tall.
Object.assign(GATHER, {
  reach: 0.8, // 1.15
  pull: 0.08, // 0.16
  haze: 8, // 16
  crest: 11, // 22
  trough: 4, // 8
  wake: 7, // 14
  split: 1, // 2
});
