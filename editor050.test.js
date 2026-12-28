const test = require('node:test');
const assert = require('node:assert/strict');
const effects = require('./clip-effects');
const render = require('./clip-render-effects');
const clip = {start:10,end:15};

test('overlays reuse lanes at touching edges without reordering the stack', () => {
  const layers = [{start:12,end:14},{start:8,end:12},{start:11,end:17},{start:3,end:6}];
  const {rows,count} = effects.timelineRows(layers,clip);
  assert.equal(count,2);
  assert.deepEqual(rows,[0,0,1]);
  assert.equal(layers[0].start,12);
  const moved = effects.layerTime(layers[0],-1,'',clip);
  assert.deepEqual(moved,{start:11,end:13});
  assert.equal(effects.timelineRows([moved,...layers.slice(1)],clip).count,3);
});

test('legacy clips keep linear audio and dissolve, invalid values cannot enter the graph', () => {
  const fx = effects.normalize({transition:'bad',audioCurve:'bad',videoIn:1,audioOut:1},clip);
  assert.equal(fx.transition,'fade');
  assert.equal(fx.audioCurve,'tri');
  assert.equal(render.audioGraph(fx,5),'afade=t=out:st=4.000000:d=1.000000');
  assert.equal(effects.audioGain(.5,fx.audioCurve),.5);
});

test('wipe and curved audio use the shortened output clock', () => {
  for (const [transition,axis,audioCurve] of [['wipeX','X/W','qua'],['wipeY','Y/H','qsin']]) {
    const fx = effects.normalize({transition,audioCurve,speed:2,videoIn:5,videoOut:5,audioIn:5,audioOut:5},clip);
    const parts = [];
    render.videoGraph(parts,'[0:v]',fx,{horizontal:true,seconds:2.5,clipStart:10,ranges:[{start:0,end:5,outputStart:0}],layers:[]});
    assert.ok(parts.join(';').includes('lt('+axis+',min(T/1.25,(2.5-T)/1.25))'));
    assert.equal(render.audioGraph(fx,2.5).split(':curve='+audioCurve).length,3);
    assert.ok(Math.abs(effects.audioGain(.5,audioCurve)-(audioCurve === 'qua' ? .25 : Math.SQRT1_2)) < 1e-9);
  }
});
