import{I as e,N as t}from"./index-BAW5c_q-.js";import{r as n,t as r}from"./formatters-1Wac0K0g.js";async function i(t,n){if(!t)return!1;let r=(n||`receipt.jpg`).replace(/[/\\?%*:|"<>]/g,`-`);return e(async()=>{try{let e=await fetch(t,{mode:`cors`});if(!e.ok)throw Error(`HTTP error ${e.status}`);let n=await e.blob(),i=window.URL.createObjectURL(n),a=document.createElement(`a`);return a.href=i,a.download=r,document.body.appendChild(a),a.click(),document.body.removeChild(a),window.URL.revokeObjectURL(i),!0}catch(e){console.warn(`Direct blob download failed, trying Cloudinary attachment URL fallback:`,e);let n=t;if(t.includes(`cloudinary.com`)&&t.includes(`/upload/`)){let e=r.replace(/\.[^/.]+$/,``);n=t.replace(`/upload/`,`/upload/fl_attachment:${encodeURIComponent(e)}/`)}let i=document.createElement(`a`);return i.href=n,i.target=`_blank`,i.rel=`noopener noreferrer`,i.download=r,document.body.appendChild(i),i.click(),document.body.removeChild(i),!0}})}async function a(e,t=`Voucher_Receipt`){if(Array.isArray(e)&&e.length!==0)for(let n=0;n<e.length;n++){let r=e[n],a=typeof r==`string`?r:r?.url;if(!a)continue;let o=typeof r==`object`&&r?.originalName?r.originalName:``,s=a.split(`.`).pop().split(/[?#]/)[0]||`jpg`,c=[`jpg`,`jpeg`,`png`,`webp`,`gif`,`pdf`].includes(s.toLowerCase())?s:`jpg`;await i(a,o&&o.includes(`.`)?o:`${t}_${n+1}.${c}`),n<e.length-1&&await new Promise(e=>setTimeout(e,350))}}function o(e){if(!e)return{};let t=e.voucherNo||e.voucherNumber||(e._id?e._id.slice(-6).toUpperCase():`N/A`),i=e.date?r(e.date):r(e.submittedAt||new Date),a=e.submittedByName||e.submittedBy?.name||e.createdBy?.name||`Sarfraz Khan`,o=e.verifiedByName||e.verifiedBy?.name||e.checkedBy||`Khurshid Anwar`,s=e.propertyId?.plazaName||e.propertyId?.propertyName||e.entryData?.property?.plazaName||e.entryData?.property?.name||``,c=``,l=e.unitId?._id||e.unitId||e.entryData?.unitId?._id||e.entryData?.unitId;if(e.propertyId?.units&&l){let t=e.propertyId.units.find(e=>e._id?.toString()===l.toString());t&&(c=t.unitName||t.unitNumber||``)}c||=e.unit?.unitName||e.unit?.unitNumber||e.unitId?.unitName||e.unitId?.unitNumber||e.entryData?.unit?.unitName||e.entryData?.unit?.unitNumber||e.unitName||``;let u=e.tenantId?.fullName||e.tenantId?.tenantName||e.agreementId?.tenantId?.fullName||e.agreementId?.tenantId?.tenantName||e.agreementId?.tenantId?.name||e.entryData?.tenant?.fullName||e.entryData?.unit?.tenantName||``,d=e.categoryId?.name||e.entryData?.category?.name||`General Expense`,f=e.categoryId?.isMainHead?e.categoryId.name:e.categoryId?.parentCategoryId?.name||e.entryData?.category?.parentCategoryId?.name||d,p=[f,d].filter((e,t,n)=>e&&n.indexOf(e)===t).join(` `),m=e.entryType===`RENT`||e.reportCategory===`Rent`||e.sourceModule===`RENT_RECEIVED`,h=e.entryType===`OTHER_INCOME`||e.reportCategory===`Other Income`||e.sourceModule===`OTHER_INCOME`,g=e.entryType===`TRANSFER`||e.transactionType===`TRANSFER`,_=e.drAccountId?.name||e.receivingAccountId?.name||e.entryData?.drAccount?.name||``,v=e.crAccountId?.name||e.entryData?.crAccount?.name||``;if(m)_||=`Cash in Hand (Receiving Account)`,v=[s,c].filter(Boolean).join(` - `)||d||`Rental Income`;else if(h)_=_||e.receivingAccountId?.name||`Receiving Account (Bank/Cash)`,v=d;else if(g)_||=`Destination Account`,v||=`Source Account`;else if(e.entryType===`SALARY`){let t=e.salaryDetails?.employeeName||e.entryData?.payrollSnapshot?.employeeName;_||=t?`Salary Expense (${t})`:`Salary Expense`,v||=`Paid From (Bank / Cash)`}else{let t=e.expenseClassification===`PROPERTY_OWN_EXPENSE`||e.expenseClassification===`UNIT_EXPENSE`||!!e.propertyId||!!l,n=[s,c].filter(Boolean).join(` - `),r=n&&p.trim().toLowerCase().startsWith(n.trim().toLowerCase());_=t&&n?r?p.trim():`${n} ${p}`.trim():!_||/Clearing|External Parties/i.test(_)||_===f?p:_,v||=`Paid From (Bank / Cash)`}let y=e.detail||e.entryData?.detail||`No detailed narration provided.`,b=n(e.amount),x=e.status===`VERIFIED`||e.status===`POSTED`,S=x?`Verified & Posted`:`Pending Verification`,C=(e.attachments&&e.attachments.length>0?e.attachments:e.entryData?.attachments&&e.entryData.attachments.length>0?e.entryData.attachments:[]).map((e,t)=>{let n=typeof e==`string`?e:e?.url;return n?{url:n,originalName:typeof e==`object`&&e?.originalName?e.originalName:`Receipt_${t+1}.jpg`}:null}).filter(Boolean);return{vNo:t,dateStr:i,submitter:a,verifier:o,propertyName:s,unitName:c,tenantName:u,categoryName:d,drAccount:_,crAccount:v,narration:y,amountStr:b,amountNum:e.amount,isRent:m,isVerified:x,statusLabel:S,rentMonth:e.rentMonth||null,referenceNumber:e.referenceNumber||e.reference||``,attachments:C}}async function s(e){if(!e)return!1;let n=e.voucherNo||e.voucherNumber||(e._id?e._id.slice(-6).toUpperCase():`Receipt`);if(e._id)try{return await t.downloadReceiptEvidencePDF(e._id,n),!0}catch(e){console.warn(`Backend receipt PDF generation failed, falling back to client-side image slip:`,e)}return await c(e)}async function c(e,t=0){let n=o(e);if(!n.attachments||n.attachments.length===0)return alert(`No receipt image available to download.`),!1;let r=(n.attachments[t]||n.attachments[0]).url,a=new Image;if(a.crossOrigin=`anonymous`,!await new Promise(e=>{a.onload=()=>e(!0),a.onerror=()=>{console.warn(`Failed to load image with CORS, fallback to direct download`),e(!1)},a.src=r}))return await i(r,`Voucher_${n.vNo}_Receipt.jpg`);let s=document.createElement(`canvas`),c=s.getContext(`2d`),l=1e3,u=Math.min(920/a.width,1),d=Math.round(a.width*u),f=Math.round(a.height*u),p=490+f+120+60;s.width=l,s.height=p,c.fillStyle=`#ffffff`,c.fillRect(0,0,l,p),c.strokeStyle=`#cbd5e1`,c.lineWidth=2,c.strokeRect(15,15,970,p-30),c.fillStyle=`#0f172a`,c.font=`bold 26px Arial, sans-serif`,c.fillText(`PIXX TECHNOLOGIES`,40,58),c.fillStyle=`#475569`,c.font=`13px Arial, sans-serif`,c.fillText(`Basement Office 4C, Chanbeli Block, Bahria Town Lahore | Phone: 0345 9028996`,40,80),c.fillStyle=`#eff6ff`,c.strokeStyle=`#93c5fd`,c.lineWidth=1.5,c.beginPath(),c.roundRect(760,36,200,48,8),c.fill(),c.stroke(),c.fillStyle=`#1e3a8a`,c.font=`bold 18px Consolas, monospace`,c.fillText(`VN: #${n.vNo}`,775,66),c.strokeStyle=`#0f172a`,c.lineWidth=2,c.beginPath(),c.moveTo(40,98),c.lineTo(960,98),c.stroke(),c.fillStyle=`#f8fafc`,c.fillRect(40,112,920,42),c.strokeStyle=`#e2e8f0`,c.lineWidth=1,c.strokeRect(40,112,920,42),c.fillStyle=`#0f172a`,c.font=`bold 15px Arial, sans-serif`,c.fillText(`OFFICIAL PURCHASE & RECEIPT EVIDENCE SLIP`,55,138),c.fillStyle=n.isVerified?`#065f46`:`#92400e`,c.font=`bold 13px Arial, sans-serif`;let m=n.isVerified?`✓ Verified & Posted`:`● Pending Verification`;c.fillText(m,770,138),c.fillStyle=`#f8fafc`,c.strokeStyle=`#cbd5e1`,c.lineWidth=1,c.strokeRect(40,168,450,145),c.strokeRect(510,168,450,145),c.fillStyle=`#475569`,c.font=`bold 12px Arial, sans-serif`,c.fillText(`SUBMISSION & LOCATION DETAILS`,55,192),c.font=`13px Arial, sans-serif`,c.fillStyle=`#64748b`,c.fillText(`Transaction Date:`,55,220),c.fillStyle=`#0f172a`,c.font=`bold 13px Arial, sans-serif`,c.fillText(n.dateStr,190,220),c.font=`13px Arial, sans-serif`,c.fillStyle=`#64748b`,c.fillText(`Submitted By:`,55,244),c.fillStyle=`#0f172a`,c.font=`bold 13px Arial, sans-serif`,c.fillText(n.submitter,190,244),c.font=`13px Arial, sans-serif`,c.fillStyle=`#64748b`,c.fillText(`Property / Plaza:`,55,268),c.fillStyle=`#0f172a`,c.font=`bold 13px Arial, sans-serif`;let h=n.propertyName||`N/A (General)`;c.fillText(h.length>24?h.slice(0,24)+`...`:h,190,268),c.font=`13px Arial, sans-serif`,c.fillStyle=`#64748b`,c.fillText(`Unit / Shop:`,55,292),c.fillStyle=`#0f172a`,c.font=`bold 13px Arial, sans-serif`,c.fillText(n.unitName||`All Units / Building`,190,292),c.fillStyle=`#475569`,c.font=`bold 12px Arial, sans-serif`,c.fillText(`ACCOUNTS INVOLVED & HEAD`,525,192),c.font=`13px Arial, sans-serif`,c.fillStyle=`#64748b`,c.fillText(`Category Head:`,525,220),c.fillStyle=`#0f172a`,c.font=`bold 13px Arial, sans-serif`,c.fillText(n.categoryName,670,220),c.font=`13px Arial, sans-serif`,c.fillStyle=`#64748b`,c.fillText(`Debit Account (Dr):`,525,244),c.fillStyle=`#065f46`,c.font=`bold 13px Arial, sans-serif`;let g=n.drAccount||`Expense Head`;c.fillText(g.length>22?g.slice(0,22)+`...`:g,670,244),c.font=`13px Arial, sans-serif`,c.fillStyle=`#64748b`,c.fillText(`Credit Account (Cr):`,525,268),c.fillStyle=`#991b1b`,c.font=`bold 13px Arial, sans-serif`;let _=n.crAccount||`Bank / Cash Account`;c.fillText(_.length>22?_.slice(0,22)+`...`:_,670,268),c.font=`13px Arial, sans-serif`,c.fillStyle=`#64748b`,c.fillText(`Cheque / Reference:`,525,292),c.fillStyle=`#0f172a`,c.font=`bold 13px Arial, sans-serif`,c.fillText(n.referenceNumber||`N/A`,670,292),c.fillStyle=`#f8fafc`,c.fillRect(40,325,920,54),c.strokeStyle=`#cbd5e1`,c.lineWidth=1,c.strokeRect(40,325,920,54),c.fillStyle=`#64748b`,c.font=`bold 11px Arial, sans-serif`,c.fillText(`NARRATION / TRANSACTION DETAILS`,55,343),c.fillStyle=`#0f172a`,c.font=`13px Arial, sans-serif`;let v=n.narration.length>110?n.narration.slice(0,107)+`...`:n.narration;c.fillText(v,55,363),c.fillStyle=`#0f172a`,c.fillRect(40,392,920,48),c.fillStyle=`#ffffff`,c.font=`bold 15px Arial, sans-serif`,c.fillText(`TOTAL TRANSACTION AMOUNT (PKR):`,60,423),c.fillStyle=`#34d399`,c.font=`bold 24px Consolas, monospace`,c.fillText(n.amountStr,740,425),c.fillStyle=`#1e3a8a`,c.font=`bold 13px Arial, sans-serif`,c.fillText(`ATTACHED PURCHASE / RECEIPT EVIDENCE (1 of ${n.attachments.length})`,40,455),c.strokeStyle=`#cbd5e1`,c.lineWidth=1,c.beginPath(),c.moveTo(40,463),c.lineTo(960,463),c.stroke();let y=Math.round((l-d)/2);c.fillStyle=`#f8fafc`,c.fillRect(y-8,465,d+16,f+16),c.strokeStyle=`#cbd5e1`,c.lineWidth=1,c.strokeRect(y-8,465,d+16,f+16),c.drawImage(a,y,473,d,f);let b=473+f+25;return c.strokeStyle=`#e2e8f0`,c.lineWidth=1,c.beginPath(),c.moveTo(40,b),c.lineTo(960,b),c.stroke(),c.fillStyle=`#64748b`,c.font=`11px Arial, sans-serif`,c.fillText(`Prepared By: `+n.submitter,60,b+28),c.font=`10px Arial, sans-serif`,c.fillText(`Accountant (Data Entry) & Operations`,60,b+44),c.fillStyle=`#64748b`,c.font=`11px Arial, sans-serif`,c.fillText(`Verified By: `+n.verifier,740,b+28),c.font=`10px Arial, sans-serif`,c.fillText(`Financial Auditor & Manager`,740,b+44),c.fillStyle=`#94a3b8`,c.font=`10px Arial, sans-serif`,c.fillText(`Pixx Technologies Financial Systems • Generated on ${new Date().toLocaleString(`en-PK`)}`,l/2-190,b+68),new Promise(e=>{s.toBlob(t=>{if(!t){e(!1);return}let r=window.URL.createObjectURL(t),i=document.createElement(`a`);i.href=r,i.download=`Voucher_${n.vNo}_Receipt_Evidence.jpg`,document.body.appendChild(i),i.click(),document.body.removeChild(i),window.URL.revokeObjectURL(r),e(!0)},`image/jpeg`,.95)})}function l(e,t=0){let n=o(e);if(!n.attachments||n.attachments.length===0){alert(`No receipt image available to print.`);return}let r=n.attachments[t]||n.attachments[0],i=window.open(``,`_blank`,`width=900,height=950`);if(!i){alert(`Pop-up was blocked. Please allow pop-ups for this site to print.`);return}let a=`
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>Receipt Evidence - Voucher #${n.vNo}</title>
      <style>
        @page { size: A4 portrait; margin: 4mm 6mm; }
        * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        html, body { height: 100%; font-family: Arial, sans-serif; font-size: 8.5pt; color: #0f172a; margin: 0; padding: 0; background: #fff; overflow: hidden; }
        .box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 14px; height: 283mm; max-height: 283mm; display: flex; flex-direction: column; justify-content: space-between; overflow: hidden; page-break-inside: avoid; }
        .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0f172a; padding-bottom: 5px; margin-bottom: 6px; }
        .title { font-size: 13pt; font-weight: 900; margin: 0; }
        .sub { font-size: 7pt; color: #475569; margin-top: 1px; }
        .vn { font-family: monospace; font-size: 10pt; font-weight: 900; background: #eff6ff; border: 1px solid #bfdbfe; padding: 2px 8px; border-radius: 4px; }
        .banner { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 4px 8px; display: flex; justify-content: space-between; margin-bottom: 6px; font-weight: bold; font-size: 8.5pt; }
        .grid { display: flex; gap: 8px; margin-bottom: 6px; }
        .card { flex: 1; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 5px; padding: 6px 8px; font-size: 7.5pt; }
        .card-t { font-size: 6.5pt; text-transform: uppercase; font-weight: 800; color: #64748b; border-bottom: 1px solid #cbd5e1; padding-bottom: 2px; margin-bottom: 4px; }
        .row { display: flex; justify-content: space-between; margin-bottom: 2px; }
        .row span:first-child { color: #64748b; font-weight: 600; }
        .row span:last-child { color: #0f172a; font-weight: 700; }
        .narration { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 5px 8px; font-size: 7.5pt; margin-bottom: 6px; max-height: 32px; overflow: hidden; }
        .narration-label { font-size: 6.5pt; font-weight: 800; text-transform: uppercase; color: #64748b; margin-bottom: 2px; }
        .total-box { background: #0f172a; color: #fff; padding: 5px 10px; border-radius: 5px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; font-weight: 900; }
        .total-amt { font-family: monospace; font-size: 13pt; color: #34d399; }
        .img-container { flex: 1; min-height: 0; text-align: center; border: 1px solid #cbd5e1; border-radius: 5px; background: #f8fafc; padding: 6px; margin-bottom: 6px; display: flex; flex-direction: column; align-items: center; justify-content: center; overflow: hidden; }
        .receipt-photo { max-width: 100%; max-height: 108mm; object-fit: contain; border-radius: 3px; border: 1px solid #cbd5e1; }
        .sigs-wrap { flex-shrink: 0; page-break-inside: avoid; }
        .sigs { display: flex; justify-content: space-between; border-top: 1px solid #cbd5e1; padding-top: 5px; font-size: 7.5pt; color: #475569; }
      </style>
    </head>
    <body>
      <div class="box">
        <div>
          <div class="header">
            <div>
              <div class="title">PIXX TECHNOLOGIES</div>
              <div class="sub">Basement Office 4C, Chanbeli Block, Bahria Town Lahore | Phone: 0345 9028996</div>
            </div>
            <div class="vn">VN: #${n.vNo}</div>
          </div>

          <div class="banner">
            <span>OFFICIAL PURCHASE &amp; RECEIPT EVIDENCE SLIP</span>
            <span>${n.statusLabel}</span>
          </div>

          <div class="grid">
            <div class="card">
              <div class="card-t">Submission &amp; Location</div>
              <div class="row"><span>Date:</span><span>${n.dateStr}</span></div>
              <div class="row"><span>Submitted By:</span><span>${n.submitter}</span></div>
              <div class="row"><span>Property / Plaza:</span><span>${n.propertyName||`N/A`}</span></div>
              <div class="row"><span>Unit / Shop:</span><span>${n.unitName||`All Units`}</span></div>
              ${n.tenantName?`<div class="row"><span>Tenant:</span><span>${n.tenantName}</span></div>`:``}
            </div>

            <div class="card">
              <div class="card-t">Accounts Involved</div>
              <div class="row"><span>Category Head:</span><span>${n.categoryName}</span></div>
              <div class="row"><span>Debit (Dr.):</span><span>${n.drAccount}</span></div>
              <div class="row"><span>Credit (Cr.):</span><span>${n.crAccount}</span></div>
              ${n.referenceNumber?`<div class="row"><span>Cheque/Ref:</span><span>${n.referenceNumber}</span></div>`:``}
            </div>
          </div>

          <div class="narration">
            <div class="narration-label">Narration / Details</div>
            <div>${n.narration}</div>
          </div>

          <table style="width: 100%; border-collapse: collapse; margin-bottom: 6px; font-size: 7.5pt; border: 1px solid #cbd5e1; border-radius: 4px; overflow: hidden; background: #fff;">
            <thead>
              <tr style="background: #f1f5f9; text-transform: uppercase; font-weight: 800; font-size: 6.5pt; color: #475569; border-bottom: 1px solid #cbd5e1;">
                <th style="padding: 4px 8px; text-align: left;">Account / Bank or Cash</th>
                <th style="padding: 4px 8px; text-align: right; width: 110px;">Debit (Dr.)</th>
                <th style="padding: 4px 8px; text-align: right; width: 110px;">Credit (Cr.)</th>
              </tr>
            </thead>
            <tbody>
              <tr style="border-bottom: 1px solid #e2e8f0; font-weight: 600;">
                <td style="padding: 4px 8px; color: #0f172a;">${n.drAccount}</td>
                <td style="padding: 4px 8px; text-align: right; font-family: monospace; font-weight: bold; color: #059669;">${n.amountStr}</td>
                <td style="padding: 4px 8px; text-align: right; font-family: monospace; color: #94a3b8;">-</td>
              </tr>
              <tr style="font-weight: 600;">
                <td style="padding: 4px 8px; color: #0f172a;">${n.crAccount}</td>
                <td style="padding: 4px 8px; text-align: right; font-family: monospace; color: #94a3b8;">-</td>
                <td style="padding: 4px 8px; text-align: right; font-family: monospace; font-weight: bold; color: #e11d48;">${n.amountStr}</td>
              </tr>
            </tbody>
          </table>

          <div class="total-box">
            <span>TOTAL VOUCHER AMOUNT (PKR)</span>
            <span class="total-amt">${n.amountStr}</span>
          </div>
        </div>

        <div class="img-container">
          <div style="font-size: 8pt; font-weight: 800; text-transform: uppercase; color: #1e3a8a; margin-bottom: 8px;">
            Attached Purchase / Receipt Picture
          </div>
          <img src="${r.url}" alt="Receipt Evidence" class="receipt-photo" />
        </div>

        <div class="sigs-wrap">
          <div class="sigs">
            <div><strong>Prepared By:</strong> ${n.submitter}</div>
            <div><strong>Audited &amp; Approved By:</strong> ${n.verifier}</div>
          </div>
          <div style="text-align: center; font-size: 6.5pt; color: #94a3b8; margin-top: 3px;">
            Pixx Technologies Financial Systems &bull; Printed on ${new Date().toLocaleString(`en-PK`)}
          </div>
        </div>
      </div>

      <script>
        window.onload = function() {
          setTimeout(function() { window.print(); }, 400);
        };
      <\/script>
    </body>
    </html>
  `;i.document.write(a),i.document.close()}export{o as a,i,s as n,l as o,c as r,a as t};