'use client';

import { useEffect } from 'react';
import { GREETING, startSky } from './sky';

// The markup is static; startSky() updates it directly, so this component never re-renders.
export default function NewYear() {
  useEffect(() => startSky(), []);

  return (
    <>
      <canvas id="sky" aria-hidden="true" />

      <main className="message">
        <h1 id="title">{GREETING}</h1>
        <div className="clock" id="clock">
          <div id="days"><b id="d">0</b><span>days</span></div>
          <div><b id="h">00</b><span>hours</span></div>
          <div><b id="m">00</b><span>minutes</span></div>
          <div><b id="s">00</b><span>seconds</span></div>
        </div>
      </main>
      <p className="sr" id="live" aria-live="polite" />

      <div className="controls">
        <button id="sound" type="button" aria-pressed="false">Sound off</button>
        <button id="preview" type="button">Preview midnight</button>
      </div>

      <form className="wish" id="wish">
        <label className="sr" htmlFor="text">Your wish for the new year</label>
        <input id="text" maxLength={40} autoComplete="off" placeholder="Write a wish for the new year" />
        <button type="submit">Release</button>
      </form>
    </>
  );
}
