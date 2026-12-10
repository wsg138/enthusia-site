/* Read-only controls ported from the authoritative design. Data model provided by the public API adapter. */
function navigationValues(self,st,v) {
  const on=c=>c?"true":"false",show=c=>c?"":"hide";
  let i;
var menus = ['Play', 'World', 'Comm', 'News'];
for (i = 0; i < menus.length; i++) {
      (function (name) {
        v['m' + name + 'Open'] = on(st.menu === name);
        v['m' + name + 'Show'] = show(st.menu === name);
        v['tog' + name] = function () { self.setState({ menu: st.menu === name ? '' : name }); };
      })(menus[i]);
    }
v.mobOpen = on(!!st.mob);
v.mobCls = st.mob ? 'open' : '';
v.togMob = function () { self.setState({ mob: !st.mob }); };
}

function timelineOrderValues(self,st,v,on){
    var newest = st.newest === undefined ? true : !!st.newest;
    v.revCls = '';
    v.oOld = on(!newest);
    v.oNew = on(newest);
    v.goOld = function () { window.EnthusiaHistoryOrder('oldest'); self.setState({ newest: false }); };
    v.goNew = function () { window.EnthusiaHistoryOrder('newest'); self.setState({ newest: true }); };
}

class Component extends window.DesignController {
  renderVals() {
    var self = this;
    var st = Object.assign({ menu: '' }, this.state || {});
    var on = function (c) { return c ? 'true' : 'false'; };
    var show = function (c) { return c ? '' : 'hide'; };
    var v = {};
    var i;
    navigationValues(self,st,v);
    var entries = window.EnthusiaDesignModel;
    var eras = ["dev", "beta1", "beta2", "ch1", "ch2", "frontier", "phase2"];
    var kinds = ["milestone", "event", "update", "guild", "community"];
    var off = st.off || {};
    var closed = st.closed || { dev: true, beta1: true, beta2: true };
    var shown = 0;
    for (i = 0; i < entries.length; i++) {
      var visible = !off[entries[i][1]];
      if (visible) { shown++; }
      v['e' + i] = show(visible);
    }
    v.countLine = 'Showing ' + shown + ' of ' + entries.length + ' entries.';
    kinds.concat(['shots']).forEach(function (kind) {
      v['f_' + kind] = on(!off[kind]);
      v['pick_' + kind] = function () {
        var next = Object.assign({}, off);
        next[kind] = !off[kind];
        self.setState({ off: next });
      };
    });
    v.shotsCls = off.shots ? 'noshots' : '';
    v.allOn = function () { self.setState({ off: {} }); };
    v.allOff = function () {
      var next = { shots: true };
      kinds.forEach(function (kind) { next[kind] = true; });
      self.setState({ off: next });
    };
    eras.forEach(function (era) {
      var isOpen = !closed[era];
      v['open_' + era] = on(isOpen);
      v['list_' + era] = show(isOpen);
      v['lab_' + era] = isOpen ? 'Hide' : 'Show';
      v['tog_' + era] = function () {
        var next = Object.assign({}, closed);
        next[era] = isOpen;
        self.setState({ closed: next });
      };
    });
    timelineOrderValues(self,st,v,on);
    var big = st.big || {};
    for (i = 0; i < 10; i++) {
      (function (n) {
        v['z' + n] = big[n] ? 'big' : '';
        v['zoom' + n] = function () {
          var next = Object.assign({}, big);
          next[n] = !big[n];
          self.setState({ big: next });
        };
      })(i);
    }
    return v;
  }
}
window.EnthusiaDesign.mount(Component, {});
