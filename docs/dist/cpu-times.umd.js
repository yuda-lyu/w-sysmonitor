/*!
 * cpu-times v1.0.41
 * (c) 2018-2021 yuda-lyu(semisphere)
 * Released under the MIT License.
 */
!function(t,e){"object"==typeof exports&&"undefined"!=typeof module?e(exports):"function"==typeof define&&define.amd?define(["exports"],e):e((t="undefined"!=typeof globalThis?globalThis:t||self)["cpu-times"]={})}(this,function(t){"use strict";t.getCpuPercentage=function(t,e){let l=e.avgTotal-t.avgTotal;return l?(1e4-Math.round(1e4*(e.avgIdle-t.avgIdle)/l))/100:""},t.getCpuRatio=function(t,e){let l=e.totalTick-t.totalTick;if(!(l>0))return null;let o=1-(e.totalIdle-t.totalIdle)/l;return Math.min(1,Math.max(0,o))},t.getCpuTimes=function(t){let e=0,l=0;for(let{times:o}of t){for(let t in o)l+=o[t];e+=o.idle}return{totalIdle:e,totalTick:l,avgIdle:e/t.length,avgTotal:l/t.length}}});
//# sourceMappingURL=cpu-times.umd.js.map
