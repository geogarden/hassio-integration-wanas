const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');

function setup(options = {}) {
  const { window } = parseHTML('<html><body></body></html>');
  const registry = {};
  const states = {};
  const add = (domain, key, state, attributes = {}) => {
    const entity_id = `${domain}.renamed_${key}`;
    registry[entity_id] = { entity_id, translation_key: key, platform: 'wanas_community', device_id: 'wanas-device' };
    states[entity_id] = { state: String(state), attributes };
    return entity_id;
  };
  for (const [key, state] of Object.entries({ supply_airflow:138, exhaust_airflow:146, supply_fan_speed:1,
    outdoor_temperature:9.7, exhaust_temperature:11.5, supply_temperature:22.6, indoor_temperature:22.7,
    current_temperature:18.5, heat_recovery_power:600, heat_recovery_efficiency:99, filter_replacement:30 })) add('sensor', key, state);
  add('sensor','current_period',3,{ from:'05:15', until:'20:00', speed:1, temperature:22 });
  add('switch','bypass','off'); add('binary_sensor','bypass_state','off');
  add('switch','humidifier','on'); add('switch','fireplace_switch','off');
  add('number','fireplace',0);
  const calls=[];
  const hass = { entities:registry, states, language:'pl', devices:{'wanas-device':{config_entries:['entry-1']}},
    callService: async (...args) => { calls.push(args); return {response:{}}; }, callWS:async()=>({change:4.7}) };
  const context = vm.createContext({ window, document:window.document, HTMLElement:window.HTMLElement,
    customElements:window.customElements, CustomEvent:window.CustomEvent, console:{info(){}},
    IntersectionObserver:class{observe(){} disconnect(){}},
    setInterval:()=>1, clearInterval(){}, setTimeout, clearTimeout, performance, Date });
  vm.runInContext(fs.readFileSync('custom_components/wanas_community/www/wanas-cards.js','utf8'),context);
  vm.runInContext('defineCards()',context);
  const card=window.document.createElement('wanas-card'); card.setConfig(options); card.hass=hass;
  return { card, hass, calls, root:card.shadowRoot, window };
}

test('overview uses live temperatures and places efficiency next to the extra probe below the house', () => {
  const {root}=setup();
  assert.equal(root.getElementById('tExtra').textContent,'18,5°');
  assert.equal(root.getElementById('tS').textContent,'22,6°');
  assert.equal(root.getElementById('eff').textContent,'99%');
  assert.ok(root.querySelector('.diagram .house'));
  assert.equal(root.querySelectorAll('.diagram .fan').length,2);
  assert.equal(root.querySelector('.diagram #eff'),null);
  for(const id of ['tExtra','eff','effP']) assert.ok(root.querySelector('.extra #'+id));
  assert.equal(root.getElementById('effP').textContent,'Sprawność odzysku');
});

test('module controls appear only in the functions tab and use the existing entity', () => {
  const {root,calls}=setup();
  assert.equal(root.getElementById('panel-overview').querySelector('.chips'),null);
  assert.equal(root.getElementById('panel-functions').hidden,true);
  root.getElementById('tab-functions').click();
  assert.equal(root.getElementById('panel-functions').hidden,false);
  assert.equal(root.getElementById('panel-overview').hidden,true);
  assert.equal(calls.length,0);
  root.getElementById('mods').firstElementChild.click();
  assert.deepEqual(calls[0].slice(0,2),['switch','toggle']);
  assert.equal(calls[0][2].entity_id,'switch.renamed_bypass');
});

test('schedule loads lazily for the selected device, does not write and preserves unsaved edits on state updates', async () => {
  const {card,root,calls,hass}=setup();
  assert.equal(root.querySelector('wanas-schedule-card'),null);
  root.getElementById('tab-schedule').click();
  const schedule=root.querySelector('wanas-schedule-card');
  assert.equal(schedule._config.device_id,'wanas-device');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls[0][0],'wanas_community'); assert.equal(calls[0][1],'get_schedule');
  assert.equal(calls[0][2].config_entry_id,'entry-1');
  schedule._msg='unsaved';
  card.hass={...hass,states:{...hass.states,'sensor.renamed_supply_temperature':{state:'23.1',attributes:{}}}};
  assert.equal(root.querySelector('wanas-schedule-card'),schedule);
  assert.equal(schedule._msg,'unsaved'); assert.equal(calls.length,1);
  assert.equal(root.getElementById('tS').textContent,'23,1°');
  assert.equal(root.getElementById('panel-schedule').hidden,false);
});

test('timed function retains its real service and an unavailable module is disabled', () => {
  const {root,calls,card,hass}=setup();
  root.getElementById('timed').firstElementChild.click();
  assert.equal(calls[0][1],'turn_on');
  assert.equal(calls[0][2].entity_id,'switch.renamed_fireplace_switch');
  card.hass={...hass,states:{...hass.states,'switch.renamed_bypass':{state:'unavailable',attributes:{}}}};
  assert.equal(root.getElementById('mods').firstElementChild.disabled,true);
});

test('hidden sections and compact configuration remain supported', () => {
  const {root}=setup({show_modules:false,show_timed:false,show_now:false,show_diagram:false});
  assert.equal(root.querySelector('[role="tablist"]'),null);
  assert.equal(root.getElementById('tO'),null);
  const compact=setup({compact:true});
  assert.equal(compact.root.querySelector('[role="tablist"]'),null);
  assert.equal(compact.root.getElementById('g').textContent,'I');
});

test('zero and missing temperatures, unavailable efficiency and bypass do not show sample values', () => {
  const {card,hass,root}=setup();
  card.hass={...hass,states:{...hass.states,'sensor.renamed_current_temperature':{state:'0',attributes:{}},
    'sensor.renamed_heat_recovery_efficiency':{state:'unavailable',attributes:{}}}};
  assert.equal(root.getElementById('tExtra').textContent,'0,0°');
  assert.equal(root.getElementById('eff').textContent,'—');
  card.hass={...hass,states:{...hass.states,'sensor.renamed_current_temperature':{state:'unavailable',attributes:{}},
    'switch.renamed_bypass':{state:'on',attributes:{}}}};
  assert.equal(root.getElementById('tExtra').textContent,'—');
  assert.equal(root.getElementById('eff').textContent,'bypass');
});

test('flow gradients follow sensor temperatures and use neutral colour for missing readings', () => {
  const {card,root,hass}=setup();
  for(const id of ['tO','tX']) assert.equal(root.getElementById(id).classList.contains('outdoor-side'),true);
  for(const id of ['tI','tS']) assert.equal(root.getElementById(id).classList.contains('home-side'),true);
  assert.equal(root.querySelector('.sides .outdoor-side').textContent,'Na zewnątrz');
  assert.equal(root.querySelector('.sides .home-side').textContent,'W domu');
  assert.equal(root.getElementById('gS0').getAttribute('stop-color'),'rgb(105,172,83)');
  for (const suffix of ['O','I','X','S']) {
    const reading = root.getElementById('t' + suffix);
    assert.match(reading.style.fill, /color-mix/);
    assert.equal(root.getElementById('label' + suffix).style.fill, reading.style.fill);
  }
  assert.equal(root.getElementById('labelExtra').style.color, root.getElementById('tExtra').style.color);
  assert.equal(root.getElementById('gS1').getAttribute('stop-color'),'rgb(255,206,97)');
  card.hass={...hass,states:{...hass.states,'sensor.renamed_outdoor_temperature':{state:'35',attributes:{}}}};
  assert.equal(root.getElementById('gS0').getAttribute('stop-color'),'rgb(157,25,38)');
  assert.equal(root.getElementById('gE0').getAttribute('stop-color'),'rgb(255,205,95)');
  card.hass={...hass,states:{...hass.states,'sensor.renamed_outdoor_temperature':{state:'unavailable',attributes:{}}}};
  assert.equal(root.getElementById('gS0').getAttribute('stop-color'),'var(--wc-soft)');
  assert.equal(root.getElementById('tO').textContent,'—');
});

test('COMBO maps home supply and before humidifier to the right detail links', () => {
  for (const compact of [false,true]) {
    const {card,hass,root}=setup({compact});
    const id='sensor.renamed_supply_temperature';
    card.hass={...hass,states:{...hass.states,[id]:{state:'22.6',attributes:{combo_supply:true,recovery_source:'factory'}}}};
    if (compact) {
      assert.match(root.getElementById('l2').textContent,/Nawiew do domu 18,5/);
      continue;
    }
    assert.equal(root.getElementById('tS').textContent,'18,5°');
    assert.equal(root.getElementById('tS').dataset.k,'current_temperature');
    assert.equal(root.getElementById('labelExtra').textContent,'Przed nawilżaczem');
    assert.equal(root.getElementById('tExtra').dataset.k,'supply_temperature');
    assert.equal(root.getElementById('tExtra').textContent,'22,6°');
  }
});

test('COMBO humidity tab follows renamed sensors, disappears on removal and never sends commands',()=>{
 const {card,hass,root,calls}=setup();
 assert.equal(root.getElementById('tab-evap'),null);
 const initial=hass.entities;
 hass.entities={...initial};
 for(const [key,state,unit] of [['mat','wetting',''],['rate',.251,'L/h'],['power',171,'W']]){
  const id='sensor.renamed_evap_'+key;
  hass.entities[id]={entity_id:id,translation_key:'monitor_evap_'+key,platform:'wanas_community',device_id:'wanas-device'};
  hass.states[id]={state:String(state),attributes:{unit_of_measurement:unit}};
 }
 card.hass=hass;
 root.getElementById('tab-evap').click();
 assert.equal(root.getElementById('panel-evap').hidden,false);
 assert.equal(root.getElementById('evapStatus').textContent,'Zwilżanie');
 assert.equal(root.getElementById('evap-rate').textContent,'251 ml/h');
 assert.equal(root.getElementById('evap-power').textContent,'171 W');
 hass.states['sensor.renamed_evap_power'].state='unavailable';card.hass=hass;
 assert.equal(root.getElementById('evap-power').textContent,'—');
 root.getElementById('tab-overview').click();
 assert.equal(root.getElementById('panel-evap').hidden,true);
 hass.entities=initial;card.hass=hass;
 assert.equal(root.getElementById('tab-evap'),null);
 assert.deepEqual(calls,[]);
});

test('humidifier view honours hidden diagram, runtime and observed pump state',()=>{
 const {card,hass,root}=setup({initial_tab:'evap',show_diagram:false});
 hass.entities={...hass.entities};
 for(const [key,state,unit] of [['mat','stable',''],['rate',.1476,'L/h'],['day',.02803,'L'],['runtime_day',.13,'h'],['off_minutes','unknown','min']]){
  const id='sensor.test_'+key;
  hass.entities[id]={entity_id:id,translation_key:'monitor_evap_'+key,platform:'wanas_community',device_id:'wanas-device'};
  hass.states[id]={state:String(state),attributes:{unit_of_measurement:unit,humidifier_on:true}};
 }
 card.hass=hass;
 assert.equal(root.querySelector('.diagram'),null);
 assert.equal(root.getElementById('panel-evap').hidden,false);
 assert.equal(root.getElementById('evap-day').textContent,'28 ml');
 assert.equal(root.getElementById('evap-runtime_day').textContent,'00:07:48');
 assert.match(root.getElementById('projection').textContent,/3,54 l/);
 assert.equal(root.getElementById('evap-off_minutes').parentElement.hidden,true);
 assert.ok(root.querySelector('.mediaPad.running'));
 hass.states['sensor.test_mat'].attributes.humidifier_on=false;
 hass.states['sensor.test_off_minutes'].state='1';
 card.hass=hass;
 assert.equal(root.querySelector('.mediaPad.running'),null);
 assert.equal(root.getElementById('evap-off_minutes').parentElement.hidden,false);
});
test('24 hour humidity graph follows the selected device and renamed room sensors',()=>{
 const {window,hass}=setup();
 window.customElements.define('mini-graph-card',class extends window.HTMLElement {setConfig(c){this.config=c;}});
 const card=window.document.createElement('wanas-humidity');
 card.setConfig({device_id:'wanas-device'});
 hass.entities={...hass.entities};
 for(const key of ['room_humidity','bathroom_1_humidity','bathroom_2_humidity']){
  const id='sensor.renamed_'+key;
  hass.entities[id]={entity_id:id,translation_key:key,platform:'wanas_community',device_id:'wanas-device'};
 }
 card.hass=hass;
 assert.equal(card.graph.config.hours_to_show,24);
 assert.equal(card.graph.config.entities.length,3);
 assert.equal(card.graph.config.entities[0].entity,'sensor.renamed_room_humidity');
});

test('COMBO humidity thresholds and drying timers',()=>{
 const {card,hass,root}=setup({initial_tab:'evap',show_diagram:false});
 hass.entities={...hass.entities};
 for(const [key,state] of [['mat','drying'],['off_minutes','12'],['dry_minutes','12']]){
  const id='sensor.pad_'+key;
  hass.entities[id]={entity_id:id,translation_key:'monitor_evap_'+key,platform:'wanas_community',device_id:'wanas-device'};
  hass.states[id]={state,attributes:{unit_of_measurement:'min'}};
 }
 hass.states['sensor.pad_mat'].attributes={mode:'standby',settings:{bath_count:2,room:47,bath:70,opened:45,closed:300},rh:[47,41.5,42.9],demand_coverage_seconds_today:180,demand_unobserved_seconds_today:120};
 card.hass=hass;
 assert.equal(root.querySelectorAll('#padRH .track').length,3);
 assert.match(root.getElementById('padRH').textContent,/41,5%/);
 assert.ok(root.querySelector('.mediaPad.drying'));
 assert.equal(root.getElementById('evap-off_minutes').parentElement.hidden,true);
 assert.match(root.getElementById('coverage').textContent,/00:02:00/);
 hass.states['sensor.pad_off_minutes'].state='15';
 card.hass=hass;
 assert.equal(root.getElementById('evap-off_minutes').parentElement.hidden,false);
});
