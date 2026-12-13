// 直接使用教材的节号、计算脚本和样式，方便离线核对同一组结果。
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8').replace(/\r\n/g,'\n');
const context = {window:{}};
vm.runInNewContext(read('assets/js/textbook-data.js'), context);
const labels = ['激活函数','学习率','窄峰与平滑','记忆衰减','消息传递','注意力','微调','采谱覆盖率'];
const ids = labels.map((_, i) => '7.' + (i + 1));
const data = Object.fromEntries(ids.map(id => [id, context.window.IAC_TEXTBOOK_DATA[id]]));
const json = JSON.stringify(data, null, 2).replace(/</g, '\\u003c');
const css = read('assets/textbook-labs.css');
const engine = read('assets/js/textbook-labs.js');
const nav = ids.map((id, i) => '<a href="#' + id + '">' + id + ' ' + labels[i] + '</a>').join('\n');
const panels = ids.map(id => '<section class="textbook-lab" id="exp-' + id + '" data-textbook-lab="' + id + '" hidden></section>').join('\n');
const page = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>第 7 章 · 神经网络分节实验</title>
<style>
${css}
*{box-sizing:border-box}
html{color-scheme:light;scroll-padding-top:20px}
body{margin:0;color:#142d43;background:#fff;font:16px/1.7 system-ui,"Microsoft YaHei",sans-serif}
header,main,footer{margin:auto;width:min(1100px,92vw)}
header{padding:32px 0 18px}
header small{font-weight:600;color:#156552;letter-spacing:.08em}
h1{font-size:clamp(25px,4vw,34px);line-height:1.35;margin:8px 0} header p{margin:0 0 16px;color:#415970}
nav{display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center}
nav a,footer a{color:#225273;text-decoration:none;font-size:15px;padding:10px 12px;border-radius:6px;border:1px solid #cfdee7}
nav a[aria-current],nav a:hover,footer a:hover{background:#154865;color:#fff;border-color:#154865}
nav a:focus-visible,footer a:focus-visible{outline:3px solid #e99b43;outline-offset:2px}
main>section{margin-top:0!important}
main>section[hidden]{display:none}
table{border-collapse:collapse;width:100%;background:white}th,td{text-align:left;border:1px solid #d0dee7;font-size:.94rem}th{background:#ecf3fa}
.tl-layout>*{min-width:0}.tl-metrics{grid-template-columns:repeat(auto-fit,minmax(min(144px,100%),1fr))}
.tl-header strong{font-size:20px}.tl-header span{flex-shrink:0}
.tl-question{margin:.65rem 0 1.1rem}.tl-reflection{font-size:.96rem}.tl-actions span,.tl-model-note{color:#3e5668}
.tl-controls label{font-weight:600}.tl-controls input{margin:0}.tl-controls output{font-size:1.2rem}
.tl-metrics dd,.tl-metrics dt{overflow-wrap:anywhere}.tl-layout{margin-bottom:0}.tl-model-note{margin-bottom:.4rem}
footer{padding:20px 0 32px;font-size:14px;color:#43596c}
footer a{display:inline-block;margin-top:6px}
@media(max-width:600px){header{padding-top:18px}header p{font-size:15px}nav{display:grid;grid-template-columns:repeat(2,1fr);gap:5px}nav a{padding:10px 3px;text-align:center;font-size:14px}.tl-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.tl-header strong{font-size:17px}.tl-controls label{margin:0}.tl-controls input[type=range]{min-height:38px}.textbook-lab table :is(th,td){padding:.3rem!important;font-size:13px}}
</style></head><body>
<header id="top"><small>智能分析化学　/　第 7 章</small>
<h1>神经网络分节实验</h1>
<p>选一节，试着改变图里的一个量。可以用方向键逐步调整，实验记录保存在当前浏览器。</p>
<nav aria-label="选择实验">${nav}</nav></header>
<main>${panels}</main>
<footer>各节按给定条件计算。三张判图练习及 CNN3 的训练、测试记录见本章配套的 lab.html。<br><a href="#top">回到实验目录 ↑</a></footer>
<script>window.IAC_TEXTBOOK_DATA=${json};</script>
<script>${engine}</script>
<script>
function selectLab(){
 const key=location.hash.slice(1);
 if(key==='top' && document.querySelector('nav [aria-current]'))return;
 const id=document.getElementById('exp-'+key)?key:'7.1';
 document.querySelectorAll('main>section').forEach(e=>e.hidden=e.id!=='exp-'+id);
 document.querySelectorAll('nav a').forEach(a=>{if(a.hash==='#'+id)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
}
window.addEventListener('hashchange',selectLab);selectLab();
</script></body></html>
`;
fs.writeFileSync(path.join(__dirname, 'sections.html'), page, 'utf8');
