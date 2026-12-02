import assert from 'node:assert/strict';
import { mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createGtmScheduleMiddleware, mergePowerTimelines } from './gtmSchedule.mjs';

const TIMELINE = 'FS8B_SDC_20270131_timeline.json';
const PROCEDURE = 'FS8BSPL_PROC2027031F1.json';
const HEADER = { spacecraft: 'FS8B', instrument: 'GTM' };

function readSchedule(middleware) {
  return new Promise((resolve, reject) => {
    middleware(
      { method: 'GET', url: '/api/gtm-schedule' },
      {
        setHeader() {},
        end(text) {
          resolve(JSON.parse(text));
        }
      },
      reject
    );
  });
}

test('loads a replacement procedure and resolves each scheduled command to UTC', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'openmct-gtm-schedule-'));
  try {
    await writeFile(path.join(directory, 'gtm-schedule.config.json'), '{"inputDirectory":"."}');
    await writeFile(
      path.join(directory, TIMELINE),
      JSON.stringify({
        ...HEADER,
        dateTime: '2026/07/09 08:40:59',
        requestWindow: { start: '2027/031 01:00:00', end: '2027/035 01:00:00' },
        events: [{ utc: '2027/01/31 01:45:00', dur: 2010, procedure: PROCEDURE }]
      })
    );
    const middleware = createGtmScheduleMiddleware(directory);
    const incomplete = await readSchedule(middleware);
    assert.deepEqual(incomplete.states, []);
    assert.match(incomplete.errors[0], /Missing or invalid procedure/);

    function writeProcedure(finalOffset) {
      return writeFile(
        path.join(directory, PROCEDURE),
        JSON.stringify({
          ...HEADER,
          sections: [
            {
              lines: [
                { offset: '00:00:00.000', symbol: '', content: ' CMD CSPEUBON' },
                { offset: '00:00:02.000', symbol: '^', content: ' CMD GTM_CFG' },
                { offset: '00:33:30.000', symbol: '', content: ' CMD GTM_CFG' },
                { offset: '00:00:08.000', symbol: '^', content: ' CMD GTM_CFG' },
                { offset: finalOffset, symbol: '^', content: ' CMD CSPEUBOFF' }
              ]
            }
          ]
        })
      );
    }

    await writeProcedure('00:00:02.000');
    const first = await readSchedule(middleware);
    assert.deepEqual(first.errors, []);
    assert.deepEqual(
      first.commands.map(({ timestamp }) => new Date(timestamp).toISOString()),
      ['2027-01-31T01:45:00.000Z', '2027-01-31T02:18:40.000Z']
    );
    assert.deepEqual(
      first.states.map(({ powerOn }) => powerOn),
      [false, true, false, null]
    );

    await writeProcedure('00:00:02.500');
    const next = await readSchedule(middleware);
    assert.notEqual(next.revision, first.revision);
    assert.equal(next.commands[1].timestamp, first.commands[1].timestamp + 500);
  } finally {
    await Promise.all(
      ['gtm-schedule.config.json', TIMELINE, PROCEDURE].map((file) =>
        rm(path.join(directory, file), { force: true })
      )
    );
    await rmdir(directory);
  }
});

test('uses the most recently issued plan during an overlapping window', () => {
  const earlier = {
    name: 'earlier',
    issuedAt: 1,
    start: 100,
    end: 500,
    events: [{ timestamp: 150, powerOn: true }]
  };
  const newer = {
    name: 'newer',
    issuedAt: 2,
    start: 200,
    end: 400,
    events: [{ timestamp: 300, powerOn: true }]
  };
  const { states } = mergePowerTimelines([earlier, newer]);

  assert.deepEqual(states, [
    { timestamp: 100, powerOn: false },
    { timestamp: 150, powerOn: true },
    { timestamp: 200, powerOn: false },
    { timestamp: 300, powerOn: true },
    { timestamp: 500, powerOn: null }
  ]);
});
