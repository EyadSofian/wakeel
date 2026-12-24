import { describe, expect, it } from "vitest";
import { homeFilm } from "../../../content/home-film";
import { film } from "../../../motion";
import { cameraAt, FILM_LENGTH, SHOT_IDS, STILL } from "./play";

describe("the hero film", () => {
  it("has a camera for every second of every shot", () => {
    for (const id of SHOT_IDS) {
      const { camera, length } = film.shots[id];
      expect(camera[0][0], id).toBe(0);
      expect(camera.at(-1)?.[0], id).toBe(length);
      const times = camera.map((k) => k[0]);
      expect(times, id).toEqual([...times].sort((a, b) => a - b));
    }
  });

  it("starts and ends each move exactly on its keys", () => {
    for (const id of SHOT_IDS) {
      const { camera, length } = film.shots[id];
      expect(cameraAt(camera, 0)).toEqual(camera[0].slice(1));
      cameraAt(camera, length).forEach((v, i) => {
        expect(v).toBeCloseTo(camera.at(-1)?.[i + 1] ?? Number.NaN);
      });
    }
  });

  it("never brings the camera to rest inside a shot, and carries on through the cut", () => {
    for (const id of SHOT_IDS) {
      const { camera, length } = film.shots[id];
      const step = 1 / 30;
      for (let t = 0; t < length + film.cut; t += step) {
        const a = cameraAt(camera, t);
        const b = cameraAt(camera, t + step);
        const moved = a.reduce((n, v, i) => n + Math.abs((b[i] ?? 0) - v), 0);
        expect(moved, `${id} at ${t.toFixed(2)}`).toBeGreaterThan(0.05);
      }
    }
  });

  it("does not run past its keys", () => {
    for (const id of SHOT_IDS) {
      const { camera, length } = film.shots[id];
      for (let t = 0; t <= length; t += 0.05) {
        cameraAt(camera, t).forEach((v, n) => {
          const all = camera.map((k) => k[n + 1] ?? 0);
          expect(v, `${id} at ${t.toFixed(2)}`).toBeGreaterThanOrEqual(Math.min(...all) - 1e-9);
          expect(v, `${id} at ${t.toFixed(2)}`).toBeLessThanOrEqual(Math.max(...all) + 1e-9);
        });
      }
    }
  });

  it("holds the still frame inside the conversation, after the answer", () => {
    const before = film.shots.drop.length + film.shots.ready.length + film.shots.inbox.length;
    expect(STILL).toBeGreaterThan(before + film.shots.act.done);
    expect(STILL).toBeLessThan(before + film.shots.act.length);
    expect(FILM_LENGTH).toBeLessThan(32);
  });

  it("has a cue for each thing that lands, in both languages", () => {
    for (const c of Object.values(homeFilm)) {
      expect(c.drop.files).toHaveLength(film.shots.drop.files.length);
      expect(c.ready.channels).toHaveLength(film.shots.ready.channels.length);
      expect(c.inbox.rows).toHaveLength(film.shots.inbox.rows.length);
      expect(c.inbox.rows.map((r) => r.rank).sort()).toEqual([0, 1, 2, 3]);
      expect(c.act.cards).toHaveLength(film.shots.act.cards.length);
      expect(c.task.rows).toHaveLength(film.shots.task.rows.length);
    }
  });
});
