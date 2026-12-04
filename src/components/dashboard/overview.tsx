"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle, ArrowRight, BarChart3, CheckCircle2, CircleDollarSign, Database,
  Filter, ShieldCheck, UsersRound,
} from "lucide-react";
import type { CommercialClient, CommercialInvoice, CompanyDataset } from "@/lib/data/types";
import {
  buildOverviewAnalytics, hasSafeAcquisitionSource, manualClientSource, normalizeAcquisitionSource,
  PAID_ACQUISITION_SOURCES, type SourcePerformanceRow,
} from "@/lib/metrics/business-overview";
import { formatCurrency, formatNumber, formatPaidSourceCac, formatPercent } from "@/lib/metrics/kpis";
import { buildJourneyRows, hasOfferCreatedEvidence, hasOfferSentEvidence } from "@/lib/metrics/client-funnel";
import { isWonClient } from "@/lib/metrics/commercial-truth";
import { Card, SectionHeader, StatusPill } from "./ui";
import {
  BusinessActivityChart, CohortPaybackChart, CostOutcomeChart, SourceDecisionQuadrant, SourcePerformanceChart,
} from "./charts";
import { RecordDrilldownDrawer, type RecordDrilldown } from "./record-drilldown";

type SourceSort="spend"|"customers"|"cac"|"paid"|"roas";

export function OverviewPage({data}:{data:CompanyDataset}){
  const searchParams=useSearchParams();
  const month=searchParams.get("month");
  const scopedHref=(href:string)=>month?href+"?month="+encodeURIComponent(month):href;

  const [sourceFilter,setSourceFilter]=useState("all");
  const [campaignFilter,setCampaignFilter]=useState("all");
  const [sourceSort,setSourceSort]=useState<SourceSort>("paid");
  const [showSourceTable,setShowSourceTable]=useState(false);
  const [drilldown,setDrilldown]=useState<RecordDrilldown|null>(null);
  const [now]=useState(()=>Date.now());

  const analytics=useMemo(
    ()=>buildOverviewAnalytics(data,{source:sourceFilter,campaign:campaignFilter}),
    [data,sourceFilter,campaignFilter],
  );
  const sourceRows=analytics.sourceRows;
  const sourceOptions=sourceRows.map(item=>item.source);
  const campaignOptions=[...new Set(analytics.allRows
    .filter(row=>sourceFilter==="all"||normalizeAcquisitionSource(row.lead.source)===sourceFilter)
    .map(row=>row.lead.campaign).filter(value=>value&&value!=="—"))].sort();
  const scopeLabel=[
    sourceFilter==="all"?"All sources":sourceFilter,
    campaignFilter==="all"?null:campaignFilter,
  ].filter(Boolean).join(" · ");
  const hasAcquisitionFilter=sourceFilter!=="all"||campaignFilter!=="all";

  const spendRows=buildSpendEvidence(data,sourceRows,sourceFilter,campaignFilter);
  const selectedLeadIds=new Set(analytics.rows.flatMap(row=>row.leadIds));
  const selectedOffers=(data.commercialOffers??[]).filter(item=>selectedLeadIds.has(item.leadId));
  const selectedSentOffers=selectedOffers.filter(hasOfferSentEvidence);
  const selectedClients=clientsForRows(data,analytics.rows);
  const wonClients=(data.commercialClients??[]).filter(client=>analytics.economics.wonClientIds.includes(client.id)).sort((a,b)=>b.paidTotal-a.paidTotal||a.name.localeCompare(b.name));
  const sourceAttributedWonClients=(data.commercialClients??[]).filter(client=>analytics.economics.sourceAttributedClientIds.includes(client.id)).sort((a,b)=>b.paidTotal-a.paidTotal||a.name.localeCompare(b.name));
  const paidSourceWonClients=(data.commercialClients??[]).filter(client=>analytics.economics.paidSourceWonClientIds.includes(client.id)).sort((a,b)=>b.paidTotal-a.paidTotal||a.name.localeCompare(b.name));
  const cohortPaidWonClients=[...analytics.cohort.sourceAttributedPaidClients]
    .sort((a,b)=>b.paidTotal-a.paidTotal||a.name.localeCompare(b.name));
  const coveredSourceSet=new Set(analytics.economics.coveredSources);
  const coveredRows=campaignFilter!=="all"?analytics.rows:analytics.rows.filter(row=>coveredSourceSet.has(normalizeAcquisitionSource(row.lead.source)));
  const coveredLeadIds=new Set(coveredRows.flatMap(row=>row.leadIds));
  const coveredSentOffers=selectedSentOffers.filter(item=>coveredLeadIds.has(item.leadId));
  const dueOffers=selectedOffers.filter(item=>item.isOpen&&item.followUpAt&&new Date(item.followUpAt).getTime()<=now);
  const outstandingInvoices=analytics.business.invoices.filter(item=>netInvoice(item)>item.paidTotal);
  const unattributedWon=(data.commercialClients??[]).filter(client=>isWonClient(client)&&!hasSafeAcquisitionSource(resolvedClientSource(data,client)));
  const undatedCohortClients=analytics.dateCoverage.withoutTrustedMonth;
  const acquisitionDateConflicts=analytics.dateCoverage.dateConflict.length;
  const sourceKnownNoLinkedLead=analytics.dateCoverage.noLinkedKnownSource.length;
  const unknownNoLinkedLead=analytics.dateCoverage.noLinkedUnknownSource.length;
  const unattributedPaid=unattributedWon.reduce((sum,item)=>sum+item.paidTotal,0);
  const affectedCoverageClients=coverageGapClients(data);
  const integrationIssues=data.integrations.filter(item=>item.status!=="Connected"||!item.lastSuccess);
  const neverReachedPaid=analytics.rows.filter(row=>
    PAID_ACQUISITION_SOURCES.has(normalizeAcquisitionSource(row.lead.source))
    && !row.isCommercialClient && row.offers.length===0
    && NEVER_REACHED_STATUSES.has(String(row.lead.crmStatus??"").trim().toLowerCase())
  );
  const visitedNoOffer=analytics.rows.filter(row=>
    !row.isCommercialClient && row.offers.length===0
    && VISITED_NO_OFFER_STATUSES.has(String(row.lead.crmStatus??"").trim().toLowerCase())
  );
  const commercialLedgerClients=(data.commercialClients??[]).filter(isWonClient);
  const paidLedgerClients=commercialLedgerClients.filter(client=>client.paidTotal>0).sort((a,b)=>b.paidTotal-a.paidTotal||a.name.localeCompare(b.name));
  const invoicedLedgerClients=commercialLedgerClients.filter(client=>client.invoicedTotal>0).sort((a,b)=>b.invoicedTotal-a.invoicedTotal||a.name.localeCompare(b.name));

  const insight=managementInsight(analytics);
  const monthly=(data.businessDecision?.monthly??[]).map(item=>({
    month:item.month,label:item.label,won:item.wonProjectValue,invoiced:item.invoiced,
    paid:item.paid,spend:item.spend,complete:item.complete,
  }));
  const displayedSourceRows=sourceFilter==="all"
    ? sourceRows
    : sourceRows.filter(row=>row.source===sourceFilter);
  const scopedPerformanceRows:SourcePerformanceRow[]=campaignFilter==="all"
    ? displayedSourceRows
    : [{
        source:campaignFilter,
        spend:analytics.economics.costState==="missing"?null:analytics.economics.coveredSpend,
        costState:analytics.economics.costState==="missing"?"missing":"known",
        spendNote:"Campaign-level acquisition scope",
        isManualSpend:false,recurringSpend:0,
        leads:analytics.cohort.unique,deliveredLeads:null,supplierOnlyLeads:0,supplierMatchedPeople:null,leadCountNote:"",qualified:analytics.cohort.qualified,visits:analytics.cohort.visits,
        offers:analytics.cohort.offers,customers:analytics.cohort.customers,
        sourceKnownClients:analytics.economics.wonCustomers,
        wonClients:analytics.economics.wonCustomers,
        sourceClientIds:analytics.economics.wonClientIds,
        attributableClients:analytics.economics.datedCohortCustomers,
        datedCohortClients:analytics.economics.datedCohortCustomers,
        undatedClients:Math.max(0,analytics.economics.wonCustomers-analytics.economics.datedCohortCustomers),
        clientIds:analytics.economics.datedCohortClientIds,
        sourceProjectValueExclVat:analytics.economics.cohortValueExclVat,
        sourceProjectValueInclVat:analytics.cohort.projectValueInclVat,
        sourceInvoicedValue:analytics.cohort.invoicedToDate,
        sourcePaidValue:analytics.economics.cohortPaidValue,
        projectValueExclVat:analytics.economics.cohortValueExclVat,
        projectValueInclVat:analytics.cohort.projectValueInclVat,
        invoicedValue:analytics.cohort.invoicedToDate,
        paidValue:analytics.economics.cohortPaidValue,
        cpl:analytics.economics.cpl,costQualified:analytics.economics.costQualified,
        costVisit:analytics.economics.costVisit,costOffer:analytics.economics.costOffer,
        cac:analytics.economics.cac,cohortCashRoas:analytics.economics.cohortCashRoas,
      }];
  const sortedSources=[...scopedPerformanceRows].sort((a,b)=>sourceComparator(a,b,sourceSort));
  const sourceChartRows=sortedSources.map(row=>({
    source:row.source,spend:row.spend,paid:row.sourcePaidValue,customers:row.sourceKnownClients,
  }));

  const openSource=(source:string)=>{
    const normalized=normalizeAcquisitionSource(source);
    const leadRows=analytics.allRows.filter(row=>normalizeAcquisitionSource(row.lead.source)===normalized);
    const leadIds=new Set(leadRows.flatMap(row=>row.leadIds));
    const clients=(data.commercialClients??[]).filter(client=>{
      const manual=manualClientSource(data,client);
      return Boolean(client.matchedLeadId&&leadIds.has(client.matchedLeadId))
        || normalizeAcquisitionSource(manual??"")===normalized;
    }).sort((a,b)=>b.paidTotal-a.paidTotal||a.name.localeCompare(b.name));
    const clientIds=new Set(clients.map(client=>client.externalId));
    setDrilldown({
      title:normalized+" records",subtitle:data.periodLabel,initialKind:"clients",
      leads:leadRows.map(row=>row.lead),clients,
      offers:(data.commercialOffers??[]).filter(item=>normalizeAcquisitionSource(item.source)===normalized),
      projects:(data.allCommercialProjects??data.periodCommercialProjects??[]).filter(item=>normalizeAcquisitionSource(item.source)===normalized||Boolean(item.externalClientId&&clientIds.has(item.externalClientId))),
      invoices:(data.allCommercialInvoices??data.periodCommercialInvoices??[]).filter(item=>normalizeAcquisitionSource(item.source)===normalized||Boolean(item.externalClientId&&clientIds.has(item.externalClientId))),
      spendRows:buildSpendEvidence(data,sourceRows,normalized,"all"),
    });
  };

  const openMonth=(selectedMonth:string)=>{
    if(!/^\d{4}-\d{2}$/.test(selectedMonth))return;
    const rawLeads=(data.acquisitionLeads??data.leads).filter(item=>item.date.slice(0,7)===selectedMonth);
    const monthRows=buildJourneyRows({...data,leads:rawLeads});
    const leads=monthRows.map(item=>item.lead);
    const leadIds=new Set(monthRows.flatMap(item=>item.leadIds));
    const clients=(data.commercialClients??[]).filter(client=>{
      if(!isWonClient(client))return false;
      return Boolean(client.matchedLeadId&&leadIds.has(client.matchedLeadId));
    }).sort((a,b)=>b.paidTotal-a.paidTotal||a.name.localeCompare(b.name));
    const projects=(data.allCommercialProjects??data.periodCommercialProjects??[]).filter(item=>item.date.slice(0,7)===selectedMonth);
    const invoices=(data.allCommercialInvoices??data.periodCommercialInvoices??[]).filter(item=>item.date.slice(0,7)===selectedMonth);
    const monthMetric=data.businessDecision?.monthly.find(item=>item.month===selectedMonth);
    const spendRows=(monthMetric?.spendBySource??[]).map(item=>({
      id:`${selectedMonth}:${item.source}`,
      label:monthLabel(selectedMonth),
      source:item.source,
      spend:item.spend,
      state:"known" as const,
      note:"Exact dated platform spend in this calendar month.",
    }));
    const offers=(data.commercialOffers??[]).filter(item=>leadIds.has(item.leadId));
    setDrilldown({
      title:"Monthly records · "+monthLabel(selectedMonth),
      subtitle:"Deduplicated acquired people and their linked won-client outcomes use acquisition month; unmatched ROBAWS clients are not assigned to a guessed month. Projects, invoices and platform spend use calendar activity month.",
      leads,clients,offers,projects,invoices,spendRows,
    });
  };

  const openMilestone=(key:string)=>{
    const paidRows=analytics.rows.filter(row=>PAID_ACQUISITION_SOURCES.has(normalizeAcquisitionSource(row.lead.source)));
    if(key==="acquired") return setDrilldown({title:"Known paid acquired leads",subtitle:`${scopeLabel} · ${analytics.cohort.paidCrmTracked} CRM-tracked + ${analytics.cohort.paidSupplierOnly} supplier-only paid leads`,leads:paidRows.map(row=>row.lead)});
    if(key==="tracked") return setDrilldown({title:"Paid-source CRM tracked",subtitle:scopeLabel,leads:paidRows.map(row=>row.lead)});
    if(key==="qualified") return setDrilldown({title:"Qualified paid-source leads",subtitle:scopeLabel,leads:paidRows.filter(row=>row.isQualified).map(row=>row.lead)});
    if(key==="offers-created") return setDrilldown({title:"Offer-created evidence · paid-source leads",subtitle:scopeLabel,leads:paidRows.filter(hasOfferCreatedEvidence).map(row=>row.lead),offers:paidRows.flatMap(row=>row.offers).filter((item,index,array)=>array.findIndex(other=>other.id===item.id)===index)});
    if(key==="offers") return setDrilldown({title:"Offers sent · paid-source leads",subtitle:scopeLabel,offers:paidRows.flatMap(row=>row.offers).filter(hasOfferSentEvidence).filter((item,index,array)=>array.findIndex(other=>other.id===item.id)===index)});
    return setDrilldown({title:"Source-attributed won clients",subtitle:scopeLabel+" · includes user-verified manual sources without a CRM match",initialKind:"clients",clients:cohortPaidWonClients});
  };

  return <div className="overview-v2 space-y-6">
    <section className="overview-executive">
      <div className="overview-executive-head">
        <div>
          <p className="eyebrow">Executive summary</p>
          <h1>Business performance and acquisition economics</h1>
          <p>Selected-period business activity and acquisition-cohort performance are shown side by side without mixing their time logic.</p>
        </div>
      </div>
      <div className="executive-dual-grid">
        <div className="executive-group">
          <div className="executive-group-head"><span>Business this period</span><small>Calendar-period ROBAWS activity · incl. VAT</small></div>
          <div className="executive-group-metrics">
            <SummaryMetric label="Offers created" value={formatNumber(analytics.business.offersCreated)} note="Exact ROBAWS creation date" onClick={()=>setDrilldown({title:"Offers created in selected period",subtitle:data.periodLabel,offers:analytics.business.offers.filter(item=>item.date>=data.periodLabel.slice(0,10)&&item.date<=data.periodLabel.slice(-10))})}/>
            <SummaryMetric label="Won project value" value={formatCurrency(analytics.business.wonValueInclVat)} onClick={()=>setDrilldown({title:"Projects won in selected period",subtitle:data.periodLabel,projects:analytics.business.projects})}/>
            <SummaryMetric label="Invoiced" value={formatCurrency(analytics.business.invoicedInclVat)} onClick={()=>setDrilldown({title:"Invoices in selected period",subtitle:data.periodLabel,invoices:analytics.business.invoices})}/>
            <SummaryMetric label="Paid value on period invoices" value={formatCurrency(analytics.business.paidValueOnPeriodInvoices)} note="Not payment-date cash" onClick={()=>setDrilldown({title:"Period invoices with paid value",subtitle:data.periodLabel,invoices:analytics.business.invoices.filter(item=>item.paidTotal>0)})}/>
            <SummaryMetric label="Projects won" value={formatNumber(analytics.business.wonProjects)} onClick={()=>setDrilldown({title:"Projects won in selected period",subtitle:data.periodLabel,projects:analytics.business.projects})}/>
          </div>
        </div>
        <div className="executive-group is-marketing">
          <div className="executive-group-head"><span>Marketing acquisition cohort</span><small>{hasAcquisitionFilter?"Filtered acquisition scope: "+scopeLabel+" · all-time company ledger remains separate":"Acquired people in the selected period and their later outcomes"}</small></div>
          <div className="executive-group-metrics">
            <SummaryMetric label="Covered paid-source spend" value={formatCurrency(analytics.economics.coveredSpend)} note={analytics.economics.missingCostSources.length?"Partial cost coverage":"Bank/synced paid-source cost"} onClick={()=>setDrilldown({title:"Acquisition spend evidence",subtitle:scopeLabel,initialKind:"spend",spendRows})}/>
            <SummaryMetric label="Known paid acquisitions" value={formatNumber(analytics.cohort.knownPaidAcquired)} note={formatNumber(analytics.cohort.paidCrmTracked)+" CRM-tracked · "+formatNumber(analytics.cohort.paidSupplierOnly)+" supplier-only paid leads"} onClick={()=>openMilestone("acquired")}/>
            <SummaryMetric label="Company won clients" value={formatNumber(analytics.commercialLedger.wonClientCount)} note="Canonical ROBAWS truth · project/invoice evidence" onClick={()=>setDrilldown({title:"Company won clients",subtitle:"ROBAWS project or invoice evidence",initialKind:"clients",clients:analytics.commercialLedger.clients})}/>
            {hasAcquisitionFilter&&<SummaryMetric label="Selected-scope won clients" value={formatNumber(analytics.economics.wonCustomers)} note={scopeLabel+" · subset of company won clients"} onClick={()=>setDrilldown({title:"Selected-scope won clients",subtitle:scopeLabel,initialKind:"clients",clients:wonClients})}/>}
            <SummaryMetric label={hasAcquisitionFilter?"Selected-scope source-known won":"Source-known won clients"} value={formatNumber(analytics.economics.sourceAttributedCustomers)} note={hasAcquisitionFilter?"Known source inside "+scopeLabel:"Company won clients with a known acquisition source"} onClick={()=>setDrilldown({title:"Source-known won clients",subtitle:scopeLabel,initialKind:"clients",clients:sourceAttributedWonClients})}/>
            <SummaryMetric label="Paid-source CAC" value={formatPaidSourceCac(analytics.economics.cac, analytics.economics.coveredSources.length > 0)} note={"Covered spend / "+formatNumber(analytics.economics.paidSourceWonCustomers)+" paid-source won clients"} onClick={()=>setDrilldown({title:"Paid-source CAC evidence",subtitle:scopeLabel,initialKind:"clients",clients:paidSourceWonClients,spendRows:spendRows.filter(item=>item.state==="known")})}/>
          </div>
        </div>
      </div>
      <div className="ledger-strip">
        <div className="ledger-strip-label"><span>ROBAWS commercial ledger · all time</span><small>{formatNumber(analytics.commercialLedger.commercialStatusClients.length)} ROBAWS commercial-status records · {formatNumber(analytics.commercialLedger.acceptedPendingClientCount)} accepted-only awaiting project/invoice evidence</small></div>
        <SummaryMetric label="Won clients" value={formatNumber(analytics.commercialLedger.wonClientCount)} note={formatNumber(analytics.commercialLedger.projectBackedClientCount)+" project-backed"} onClick={()=>setDrilldown({title:"Realized won clients",subtitle:"ROBAWS project or invoice evidence",initialKind:"clients",clients:analytics.commercialLedger.clients})}/>
        <SummaryMetric label="Paid value" value={formatCurrency(analytics.commercialLedger.paid)} note={formatNumber(analytics.commercialLedger.payingClients)+" paying client(s)"} onClick={()=>setDrilldown({title:"Clients behind all-time paid value",subtitle:"ROBAWS commercial ledger · current paid_total, no payment-date filter",initialKind:"clients",clients:paidLedgerClients})}/>
        <SummaryMetric label="Invoiced" value={formatCurrency(analytics.commercialLedger.invoiced)} onClick={()=>setDrilldown({title:"Clients behind all-time invoiced value",subtitle:"ROBAWS commercial ledger",initialKind:"clients",clients:invoicedLedgerClients})}/>
        <SummaryMetric label="Project detail value" value={formatCurrency(analytics.commercialLedger.projectValue)} note={formatNumber((data.allCommercialProjects??[]).length)+" project records across "+formatNumber(analytics.commercialLedger.projectBackedClientCount)+" clients · one client can have multiple projects"} onClick={()=>setDrilldown({title:"ROBAWS project records",subtitle:"Detailed project rows · all time · projects are documents, not unique clients",projects:data.allCommercialProjects??[]})}/>
      </div>
    </section>

    <div className="overview-insight">
      <BarChart3 size={17}/>
      <div><strong>Current management insight</strong><p>{insight}</p></div>
    </div>

    <Card className="overview-scope-card">
      <div className="overview-scope-head">
        <div><Filter size={16}/><div><strong>Acquisition scope</strong><p>These filters change cohort, economics, source and payback views. Company-wide calendar-period business activity stays unfiltered.</p></div></div>
        <span>{scopeLabel}</span>
      </div>
      <div className="overview-scope-controls">
        <select value={sourceFilter} onChange={e=>{setSourceFilter(e.target.value);setCampaignFilter("all")}}>
          <option value="all">All sources</option>{sourceOptions.map(value=><option key={value} value={value}>{value}</option>)}
        </select>
        <select value={campaignFilter} onChange={e=>setCampaignFilter(e.target.value)}>
          <option value="all">All campaigns</option>{campaignOptions.map(value=><option key={value} value={value}>{value}</option>)}
        </select>
        {(sourceFilter!=="all"||campaignFilter!=="all")&&<button type="button" className="button-secondary" onClick={()=>{setSourceFilter("all");setCampaignFilter("all")}}>Clear filters</button>}
      </div>
    </Card>

    <section>
      <SectionHeader title="Business this period" description="Calendar-period ROBAWS activity only. Marketing filters do not change these company totals."/>
      <Card className="business-flow-card">
        <div className="business-period-meta"><button type="button" className="drillable" onClick={()=>setDrilldown({title:"Projects won in selected period",subtitle:data.periodLabel,projects:analytics.business.projects})}><strong>{formatNumber(analytics.business.wonProjects)}</strong><span>projects won during this calendar period</span></button><span>{data.periodLabel}</span></div>
        <p className="chart-footnote mb-4">This is calendar activity. The acquisition milestones below answer a different question: how many people first acquired in the selected period eventually became clients. A September project can therefore belong to an earlier or acquisition-date-unverified client.</p>
        <BusinessMoneyFlow analytics={analytics} onProjects={()=>setDrilldown({title:"Projects won in selected period",subtitle:data.periodLabel,projects:analytics.business.projects})} onInvoices={()=>setDrilldown({title:"Invoices in selected period",subtitle:data.periodLabel,invoices:analytics.business.invoices})}/>
      </Card>
    </section>

    <section>
      <SectionHeader title="Acquisition cohort" description="Marketing value follows the month the lead was acquired. Later wins, invoices and paid value stay attached to that acquisition cohort; supplier-only leads without a reliable date remain unassigned to a month."/>
      <div className="grid gap-6 xl:grid-cols-[1.05fr_.95fr]">
      <Card className="p-5">
        <SectionHeader title="Conversion milestones" description="Paid acquisition only. CRM stages use recorded CRM/ROBAWS links; the final source-attributed won-client total also includes user-verified manual source assignments without a CRM match."/>
        <div className="milestone-list">
          {analytics.cohort.milestones.map(item=><MilestoneBar key={item.key} label={item.label} value={item.value} rate={item.rate} onClick={()=>openMilestone(item.key)}/>)}
        </div>
        {!analytics.cohort.sequentialSupported&&<div className="nonsequential-note"><AlertTriangle size={15}/><div><strong>Non-sequential CRM evidence</strong><p>Some later stages exist without every earlier stage being recorded. Stage-to-stage funnel loss is therefore not shown as if the CRM were perfectly sequential.</p></div></div>}
      </Card>

      <Card className="p-5">
        <SectionHeader title="Acquisition truth" description="Won status, source attribution and acquisition-month attribution are separate facts. Missing a source or month never makes a real ROBAWS client disappear."/>
        <div className="acquisition-flow">
          <FlowStep label="CRM leads in scope" value={formatNumber(analytics.cohort.unique)} note="Deduplicated CRM people in the selected period and filters"/>
          <FlowStep label="Known acquisitions in scope" value={formatNumber(analytics.cohort.knownAcquired)} note={formatNumber(analytics.cohort.unique)+" deduped CRM people · "+formatNumber(analytics.cohort.supplierOnly)+" supplier-only"}/>
          <ArrowRight size={16}/>
          <FlowStep label="Company won clients" value={formatNumber(analytics.commercialLedger.wonClientCount)} note="single client truth · project/invoice evidence"/>
          <ArrowRight size={16}/>
          <FlowStep label="Source coverage" value={formatNumber(analytics.economics.sourceAttributedCustomers)+"/"+formatNumber(analytics.commercialLedger.wonClientCount)} note="won clients with known acquisition source"/>
          <ArrowRight size={16}/>
          <FlowStep label="Month coverage" value={formatNumber(analytics.dateCoverage.trustedCount)+"/"+formatNumber(analytics.commercialLedger.wonClientCount)} note="trusted acquisition month · cohort analysis only"/>
        </div>
        {analytics.economics.missingCostSources.length>0&&<div className="cost-missing-note"><AlertTriangle size={15}/><span>Cost missing for {analytics.economics.missingCostSources.join(", ")}. Cost-based metrics exclude those sources rather than treating them as €0.</span></div>}
      </Card>
      </div>
    </section>

    <section>
      <SectionHeader title="Acquisition economics" description="Cost metrics use only paid sources with actual cost coverage. Missing cost stays missing."/>
      <div className="economics-summary-grid">
        <EconomicsMetric label="Covered spend" value={formatCurrency(analytics.economics.coveredSpend)} note={String(analytics.economics.coveredSources.length)+" covered source(s)"} onClick={()=>setDrilldown({title:"Covered acquisition spend",subtitle:scopeLabel,initialKind:"spend",spendRows:spendRows.filter(item=>item.state==="known")})}/>
        <EconomicsMetric label="CPL" value={nullableCurrency(analytics.economics.cpl)} note={String(analytics.economics.coveredLeads)+" known leads · "+formatCurrency(analytics.economics.cplCoveredSpend)+" spend has lead-count coverage"} onClick={()=>setDrilldown({title:"Evidence behind CPL",subtitle:scopeLabel,leads:coveredRows.map(item=>item.lead),spendRows:spendRows.filter(item=>item.state==="known"&&analytics.economics.cplCoveredSources.includes(item.source))})}/>
        <EconomicsMetric label="Cost / qualified" value={nullableCurrency(analytics.economics.costQualified)} note={String(analytics.economics.coveredQualified)+" covered qualified"} onClick={()=>setDrilldown({title:"Covered qualified leads",subtitle:scopeLabel,leads:coveredRows.filter(item=>item.isQualified).map(item=>item.lead),spendRows:spendRows.filter(item=>item.state==="known")})}/>
        <EconomicsMetric label="Cost / offer" value={nullableCurrency(analytics.economics.costOffer)} note={String(analytics.economics.coveredOffers)+" covered offers"} onClick={()=>setDrilldown({title:"Covered offers",subtitle:scopeLabel,offers:coveredSentOffers,spendRows:spendRows.filter(item=>item.state==="known")})}/>
        <EconomicsMetric label="Source CAC" value={formatPaidSourceCac(analytics.economics.cac, analytics.economics.coveredSources.length > 0)} note={String(analytics.economics.paidSourceWonCustomers)+" source-attributed won clients · manual assignments included"} onClick={()=>setDrilldown({title:"Source CAC evidence",subtitle:scopeLabel+" · manual source assignments included",initialKind:"clients",clients:paidSourceWonClients,spendRows:spendRows.filter(item=>item.state==="known")})}/>
        <EconomicsMetric label="Paid-source project value" value={formatCurrency(analytics.economics.paidSourceProjectValueExclVat)} note="Detailed ROBAWS project value · excl. VAT" onClick={()=>setDrilldown({title:"Paid-source won clients",subtitle:scopeLabel,initialKind:"clients",clients:paidSourceWonClients})}/>
        <EconomicsMetric label="Paid-source paid value" value={formatCurrency(analytics.economics.paidSourcePaidValue)} note="Lifetime paid_total for paid-source won clients" onClick={()=>setDrilldown({title:"Paid-source paid value",subtitle:scopeLabel,initialKind:"clients",clients:paidSourceWonClients})}/>
        <EconomicsMetric label="Paid-source paid ROAS" value={nullableRatio(analytics.economics.cohortCashRoas)} note="Paid-source paid value / covered spend" onClick={()=>setDrilldown({title:"Paid-source ROAS evidence",subtitle:scopeLabel,initialKind:"clients",clients:paidSourceWonClients,spendRows:spendRows.filter(item=>item.state==="known")})}/>
      </div>
      <Card className="mt-4 p-5">
        <SectionHeader title="Cost per independently recorded outcome" description="Every bar uses the same covered acquisition cohort and only outcomes backed by reliable CRM or ROBAWS evidence."/>
        <CostOutcomeChart data={[
          {name:"Lead",value:analytics.economics.cpl},
          {name:"Qualified lead",value:analytics.economics.costQualified},
          {name:"Offer",value:analytics.economics.costOffer},
          {name:"Won client",value:analytics.economics.cac},
        ]}/>
      </Card>
    </section>

    <section>
      <SectionHeader title="Dated cohort payback" description={formatNumber(analytics.dateCoverage.trustedCount)+" of "+formatNumber(analytics.commercialLedger.wonClientCount)+" won clients have a trusted acquisition month. Only those clients appear in this month-level cohort view; all won clients remain visible on Customer Payback."}/>
      <div className="grid gap-6 xl:grid-cols-[1.08fr_.92fr]">
        <Card className="p-5">
          <CohortPaybackChart data={analytics.payback.series} spendReference={analytics.payback.acquisitionSpendReference}/>
          <div className="payment-timing-note"><AlertTriangle size={15}/><p>ROBAWS currently supplies invoice_date and paid_total, but no payment_date/payment_amount records. The line therefore shows cumulative paid value attached to invoices by months since acquisition, using invoice dates as the timing anchor. It is not labelled as actual cash collection timing.</p></div>
        </Card>
        <Card className="p-5">
          <div className="table-scroll"><table><thead><tr><th>Acquisition month</th><th>Acquisition spend</th><th>Customers</th><th>Project value</th><th>Invoiced to date</th><th>Paid value to date</th></tr></thead><tbody>
            {analytics.payback.cohorts.map(item=><tr key={item.month}><td className="font-semibold"><button type="button" className="client-link" onClick={()=>{
              const rows=analytics.rows.filter(row=>row.lead.date.startsWith(item.month));
              setDrilldown({title:"Acquisition cohort · "+monthLabel(item.month),subtitle:scopeLabel,leads:rows.map(row=>row.lead),clients:clientsForRows(data,rows)});
            }}>{monthLabel(item.month)}</button></td><td>{item.acquisitionSpend===null?"Not allocated":formatCurrency(item.acquisitionSpend)}{item.spendState==="synced-only"&&<small className="block text-[var(--muted)]">synced dated spend only</small>}</td><td>{item.customers}</td><td>{formatCurrency(item.projectValue)}</td><td>{formatCurrency(item.invoiced)}</td><td>{formatCurrency(item.paid)}</td></tr>)}
          </tbody></table></div>
        </Card>
      </div>
    </section>


    <section>
      <SectionHeader title="Business activity over time" description="Grouped bars show calendar-month won, invoiced and paid value on invoices. The separate line below shows only marketing spend with an exact date."/>
      <Card className="p-5">
        <BusinessActivityChart data={monthly} onMonthClick={openMonth}/>
        <p className="chart-footnote">This chart uses the ROBAWS activity month: for example, one project won in August can belong to a lead acquired in March. The cohort table above uses the original lead-acquisition month, so its August customer count can correctly be zero. Click a month to inspect acquired leads, their won-client outcomes, exact dated spend, and the calendar-month project and invoice records.</p>
      </Card>
    </section>

    <section>
      <div className="section-row">
        <SectionHeader title="Source performance" description="Full source-known business value is shown separately from dated cohort value. Cost metrics remain blank when spend is missing."/>
        <div className="source-sort-controls">
          <label>Sort by
            <select value={sourceSort} onChange={e=>setSourceSort(e.target.value as SourceSort)}>
              <option value="spend">Spend</option><option value="customers">Customers</option><option value="cac">CAC</option><option value="paid">Paid value</option><option value="roas">ROAS</option>
            </select>
          </label>
        </div>
      </div>
      <Card className="p-5">
        <SourcePerformanceChart data={sourceChartRows} onSourceClick={campaignFilter==="all"?openSource:()=>setDrilldown({title:"Campaign records · "+campaignFilter,subtitle:scopeLabel,leads:analytics.rows.map(row=>row.lead),offers:selectedSentOffers,clients:selectedClients,spendRows})}/>
        <div className="mt-4 flex justify-between gap-3">
          <p className="chart-footnote">Yellow = verified source spend. Black = full lifetime paid value for source-known won clients. Acquisition-month coverage is shown in the table only as coverage.</p>
          <button type="button" className="button-secondary" onClick={()=>setShowSourceTable(value=>!value)}>{showSourceTable?"Hide detailed table":"Show detailed table"}</button>
        </div>
        {showSourceTable&&<div className="table-scroll mt-4"><table><thead><tr><th>Source</th><th>Spend</th><th>Known leads</th><th>CRM tracked</th><th>Qualified</th><th>Offers sent</th><th>Won clients</th><th>Month coverage</th><th>Project value excl. VAT</th><th>Paid value</th><th>CPL</th><th>CAC</th><th>Paid ROAS</th></tr></thead><tbody>
          {sortedSources.map(row=>{const sourceRoas=row.spend?row.sourcePaidValue/row.spend:null;const knownLeads=row.deliveredLeads??(row.leads+row.supplierOnlyLeads);return <tr key={row.source}><td className="font-semibold"><button type="button" className="client-link" onClick={()=>campaignFilter==="all"?openSource(row.source):setDrilldown({title:"Campaign records · "+campaignFilter,subtitle:scopeLabel,leads:analytics.rows.map(item=>item.lead),offers:selectedSentOffers,clients:selectedClients,spendRows})}>{row.source}</button></td><td>{row.costState==="missing"?"Cost missing":row.spend===null?"—":formatCurrency(row.spend)}</td><td>{row.leads===0&&row.supplierOnlyLeads===0&&row.sourceKnownClients>0?<StatusPill tone="warn">Lead count missing</StatusPill>:formatNumber(knownLeads)}</td><td>{formatNumber(row.leads)}{row.supplierOnlyLeads>0&&<small className="block text-[var(--muted)]">+{row.supplierOnlyLeads} supplier-only</small>}</td><td>{row.qualified}</td><td>{row.offers}</td><td>{row.wonClients}</td><td>{row.datedCohortClients}/{row.wonClients}{row.undatedClients>0&&<small className="block text-amber-700">{row.undatedClients} month unresolved</small>}</td><td>{formatCurrency(row.sourceProjectValueExclVat)}</td><td className="font-semibold">{formatCurrency(row.sourcePaidValue)}</td><td>{nullableCurrency(row.cpl)}</td><td>{formatPaidSourceCac(row.cac, row.costState === "known" && row.spend !== null)}</td><td>{nullableRatio(sourceRoas)}</td></tr>})}
        </tbody></table>{sortedSources.some(row=>row.deliveredLeads!==null)&&<p className="chart-footnote mt-3">Supplier lead evidence is shown at source level. Company totals count matched supplier identities only once and add only supplier-only people absent from CRM.</p>}</div>}
      </Card>
      <Card className="mt-4 p-5">
        <SectionHeader title="Source decision quadrant" description="Full-source CAC on the X axis and source paid value on the Y axis. Median lines are descriptive references, not targets."/>
        <SourceDecisionQuadrant data={sortedSources.map(row=>({source:row.source,cac:row.cac,paid:row.sourcePaidValue,customers:row.attributableClients}))}/>
      </Card>
    </section>


    <section>
      <SectionHeader title="Paid conversion evidence" description="Rates use deduplicated paid-source CRM people. Supplier-only leads stay in acquisition totals but do not receive CRM stages without evidence. This section does not invent stage-to-stage loss when CRM evidence is non-sequential."/>
      <Card className="p-5">
        <div className="conversion-diagnostics-grid">
          {analytics.conversion.leadRelative.map(item=><ConversionRate key={item.key} label={item.label} numerator={item.numerator} denominator={item.denominator} rate={item.rate}/>)}
        </div>
        {analytics.conversion.sequentialSupported
          ?<div className="sequential-conversion"><div className="sequential-conversion-head"><strong>Sequential evidence available</strong><span>Record-level subset checks passed</span></div><div className="conversion-diagnostics-grid">{analytics.conversion.sequential.map(item=><ConversionRate key={item.key} label={item.label} numerator={item.numerator} denominator={item.denominator} rate={item.rate}/>)}</div></div>
          :<div className="nonsequential-note"><AlertTriangle size={15}/><div><strong>Stage evidence is non-sequential</strong><p>Some later-stage records exist without every earlier stage being recorded. Negative or misleading stage-drop calculations are intentionally suppressed.</p></div></div>}
      </Card>
    </section>

    <section>
      <SectionHeader title="Action required" description="Only issues supported by current records are shown. Each item opens the evidence or the relevant control page."/>
      <div className="action-grid">
        {dueOffers.length>0&&<ActionButton title="Offers need follow-up" value={formatNumber(dueOffers.length)} detail={formatCurrency(dueOffers.reduce((sum,item)=>sum+item.priceInclVat,0))+" open value has a follow-up date that is due."} onClick={()=>setDrilldown({title:"Offers with follow-up due",subtitle:scopeLabel,offers:dueOffers})}/>}
        {analytics.business.notYetInvoicedPeriodGap>0&&<ActionButton title="Won value exceeds period invoicing" value={formatCurrency(analytics.business.notYetInvoicedPeriodGap)} detail="Aggregate calendar-period gap. It is not labelled lost because invoice timing can lag project wins." onClick={()=>setDrilldown({title:"Projects won in selected period",subtitle:data.periodLabel,projects:analytics.business.projects})}/>}
        {analytics.business.outstanding>0&&<ActionButton title="Outstanding on period invoices" value={formatCurrency(analytics.business.outstanding)} detail="Current unpaid balance on invoices dated in the selected period." onClick={()=>setDrilldown({title:"Outstanding period invoices",subtitle:data.periodLabel,invoices:outstandingInvoices})}/>}
        {analytics.economics.missingCostSources.length>0&&<ActionButton title="Source cost missing" value={formatNumber(analytics.economics.missingCostSources.length)} detail="CAC and cohort cash ROAS cannot be calculated for these paid sources." onClick={()=>setDrilldown({title:"Sources with missing cost",subtitle:scopeLabel,initialKind:"spend",spendRows:spendRows.filter(item=>item.state==="missing")})}/>}
        {unattributedWon.length>0&&<ActionButton title="Won clients without known source" value={formatNumber(unattributedWon.length)} detail={formatCurrency(unattributedPaid)+" paid value cannot be safely assigned to acquisition."} onClick={()=>setDrilldown({title:"Won clients without acquisition source",subtitle:"ROBAWS commercial customers",initialKind:"clients",clients:unattributedWon})}/>}
        {undatedCohortClients>0&&<ActionLink title="Won clients without trusted acquisition month" value={formatNumber(undatedCohortClients)} detail={formatNumber(sourceKnownNoLinkedLead)+" source-known client(s) have no linked CRM lead · "+formatNumber(acquisitionDateConflicts)+" have a date conflict · "+formatNumber(unknownNoLinkedLead)+" have no known source/CRM link. They stay visible in business and Customer Payback views."} href={scopedHref("/data-health")}/>}
        {acquisitionDateConflicts>0&&<ActionLink title="Won-client acquisition date conflicts" value={formatNumber(acquisitionDateConflicts)} detail="ROBAWS client evidence predates the linked CRM lead date for these won clients, so monthly cohort attribution is suppressed." href={scopedHref("/data-health")}/>}
        {(analytics.coverage.missingInvoices>0||analytics.coverage.missingProjects>0)&&<ActionButton title="ROBAWS detail coverage incomplete" value={String(analytics.coverage.loadedInvoices)+"/"+String(analytics.coverage.expectedInvoices)+" invoices"} detail={String(analytics.coverage.missingInvoices)+" invoice row(s) and "+String(analytics.coverage.missingProjects)+" project row(s) are not represented in the detailed snapshot."} onClick={()=>setDrilldown({title:"Clients affected by ROBAWS detail gaps",subtitle:"Reconciliation coverage",initialKind:"clients",clients:affectedCoverageClients})}/>}
        {analytics.coverage.projectValueGap>0.01&&<ActionButton title="Project value reconciliation gap" value={formatCurrency(analytics.coverage.projectValueGap)} detail={"Detailed project rows total "+formatCurrency(analytics.coverage.loadedProjectValue)+" while the ROBAWS client aggregate reports "+formatCurrency(analytics.coverage.clientAggregateProjectValue)+". The aggregate can include offer values not safely attributable as won project value."} onClick={()=>setDrilldown({title:"Detailed ROBAWS projects",subtitle:"Use project rows for won-value attribution until aggregate logic is reconciled",projects:data.allCommercialProjects??[]})}/>}
        {data.dataHealth.duplicates>0&&<ActionLink title="Potential duplicate leads" value={formatNumber(data.dataHealth.duplicates)} detail="Review duplicate candidates before trusting unique-lead conversion." href={scopedHref("/data-health")}/>}
        {neverReachedPaid.length>0&&<ActionButton title="Paid leads never reached" value={formatNumber(neverReachedPaid.length)} detail={(analytics.economics.cpl===null?"":"≈ "+formatCurrency(neverReachedPaid.length*analytics.economics.cpl)+" of acquisition cost at the current CPL. ")+"CRM status is unreachable, voicemail or not yet contacted, and no offer exists."} onClick={()=>setDrilldown({title:"Paid leads never reached",subtitle:scopeLabel,leads:neverReachedPaid.map(row=>row.lead)})}/>}
        {visitedNoOffer.length>0&&<ActionButton title="Visited, no offer yet" value={formatNumber(visitedNoOffer.length)} detail="CRM says the visit happened and an offer is still to be made, but ROBAWS has no offer for these people." onClick={()=>setDrilldown({title:"Visited without offer",subtitle:scopeLabel,leads:visitedNoOffer.map(row=>row.lead)})}/>}
        {integrationIssues.length>0&&<ActionLink title="Integration sync needs review" value={formatNumber(integrationIssues.length)} detail={integrationIssues.map(item=>item.name).join(", ")} href={scopedHref("/data-health")}/>}
        {dueOffers.length===0&&neverReachedPaid.length===0&&visitedNoOffer.length===0&&analytics.business.notYetInvoicedPeriodGap===0&&analytics.business.outstanding===0&&analytics.economics.missingCostSources.length===0&&unattributedWon.length===0&&undatedCohortClients===0&&acquisitionDateConflicts===0&&analytics.coverage.missingInvoices===0&&analytics.coverage.missingProjects===0&&analytics.coverage.projectValueGap<=0.01&&data.dataHealth.duplicates===0&&integrationIssues.length===0&&
          <div className="action-clear"><CheckCircle2 size={17}/><strong>No supported action alert is currently triggered.</strong></div>}
      </div>
    </section>

    <section>
      <SectionHeader title="Data trust / coverage" description="Marketing, CRM, ROBAWS and attribution are evaluated separately. Every warning explains which business metric it affects."/>
      <div className="trust-v2-grid">
        <TrustPanel title="Marketing data" icon={<CircleDollarSign size={16}/>} items={[
          trustFromCoverage("Spend coverage",analytics.attribution.spendCoverage,String(analytics.attribution.paidSourcesWithCost)+" / "+String(analytics.attribution.paidSources)+" paid source(s) have cost. Missing cost blocks source CAC and cohort cash ROAS."),
          trustIntegration("Google Ads",data.integrations.find(item=>item.provider==="google_ads")),
          trustIntegration("Meta",data.integrations.find(item=>item.provider==="meta")),
        ]}/>
        <TrustPanel title="CRM data" icon={<UsersRound size={16}/>} items={[
          trustCount("CRM lead-source field gaps",data.dataHealth.missingSource,"CRM field coverage only. Won-client source attribution is checked separately in the Attribution panel."),
          trustCount("Missing campaign",data.dataHealth.missingCampaign,"Affects campaign-level economics."),
          trustCount("Potential duplicates",data.dataHealth.duplicates,"Affects unique leads and conversion rates."),
          trustCount("Supplier-only leads without CRM date",analytics.cohort.supplierOnly,"Included in known acquired totals but excluded from monthly cohorts."),
          trustCount("Won-client acquisition date conflicts",acquisitionDateConflicts,"ROBAWS client evidence predates the linked CRM lead date; cohort-month attribution is suppressed."),
          analytics.cohort.sequentialSupported
            ?{label:"Stage evidence",state:"Complete" as const,detail:"Current scoped records support sequential stage relationships."}
            :{label:"Stage evidence",state:"Needs review" as const,detail:"Non-sequential CRM evidence: later stages exist without every earlier stage recorded."},
        ]}/>
        <TrustPanel title="Commercial / ROBAWS" icon={<Database size={16}/>} items={[
          commercialDetailTrust("Invoice",analytics.coverage.loadedInvoices,analytics.coverage.expectedInvoices),
          commercialDetailTrust("Project",analytics.coverage.loadedProjects,analytics.coverage.expectedProjects),
          {label:"Project value reconciliation",state:(analytics.coverage.projectValueGap>0.01?"Needs review":analytics.coverage.loadedProjects>0?"Complete":"Missing") as TrustState,detail:analytics.coverage.loadedProjects===0&&analytics.coverage.expectedProjects===0?"No project records available to reconcile.":"Detailed project rows "+formatCurrency(analytics.coverage.loadedProjectValue)+" vs client aggregate "+formatCurrency(analytics.coverage.clientAggregateProjectValue)+" · gap "+formatCurrency(analytics.coverage.projectValueGap)+". Detailed rows drive won-value attribution."},
          {label:"Payment timing",state:"Partial" as const,detail:"paid_total exists, but payment_date/payment_amount do not. Paid values cannot be labelled cash collected by date."},
        ]}/>
        <TrustPanel title="Attribution" icon={<ShieldCheck size={16}/>} items={[
          trustFromCoverage("Customer source coverage",analytics.attribution.sourceCoverage,String(analytics.attribution.sourceResolved)+" / "+String(analytics.attribution.commercialCustomers)+" commercial customer(s) have a safe source."),
          trustFromCoverage("Paid-value attribution",analytics.attribution.paidValueCoverage,formatCurrency(analytics.attribution.attributedPaid)+" / "+formatCurrency(analytics.attribution.paidTotal)+" paid value is source-attributed."),
          reconciliationTrust(analytics.reconciliation),
        ]}/>
      </div>
      <div className="vat-note"><strong>VAT basis:</strong> calendar invoice/cash reporting uses incl. VAT; acquisition project value uses excl. VAT where ROBAWS provides it; marketing spend remains source-reported because the current spend records do not consistently carry VAT metadata.</div>
    </section>

    {drilldown&&<RecordDrilldownDrawer data={data} selection={drilldown} onClose={()=>setDrilldown(null)}/>}
  </div>;
}

function BusinessMoneyFlow({analytics,onProjects,onInvoices}:{analytics:ReturnType<typeof buildOverviewAnalytics>;onProjects:()=>void;onInvoices:()=>void}){
  const {business}=analytics;
  const max=Math.max(business.wonValueInclVat,business.invoicedInclVat,business.paidValueOnPeriodInvoices,1);
  const steps=[
    {label:"Won project value",value:business.wonValueInclVat,ratio:null,onClick:onProjects},
    {label:"Invoiced",value:business.invoicedInclVat,ratio:business.invoicedToWon,onClick:onInvoices},
    {label:"Paid value on period invoices",value:business.paidValueOnPeriodInvoices,ratio:business.paidToInvoiced,onClick:onInvoices},
  ];
  return <div>
    <div className="business-flow">
      {steps.map((item,index)=><div className="business-flow-step" key={item.label}>
        <button type="button" onClick={item.onClick} className="business-flow-value" title={item.label.startsWith("Paid")?"Uses paid totals attached to invoices dated in the selected period. This is not necessarily cash received during the selected period.":undefined}>
          <span>{item.label}</span><strong>{formatCurrency(item.value)}</strong>
          <i style={{width:String(item.value/max*100)+"%"}}/>
        </button>
        {index<steps.length-1&&<div className="business-flow-arrow"><ArrowRight size={18}/><span>{item.ratio===null?"":formatPercent(item.ratio)}</span></div>}
      </div>)}
    </div>
    <div className="business-flow-secondary">
      <div><span>Outstanding invoiced value</span><strong>{formatCurrency(business.outstanding)}</strong><small>Current unpaid balance on period invoices</small></div>
      <div title="This is an aggregate selected-period comparison. Period invoices can relate to projects won earlier, so it is not a project-level reconciliation."><span>Won value not yet invoiced · period gap</span><strong>{formatCurrency(business.notYetInvoicedPeriodGap)}</strong><small>Never labelled lost</small></div>
    </div>
  </div>;
}

function SummaryMetric({label,value,note,onClick}:{label:string;value:string;note?:string;onClick?:()=>void}){
  const body=<><span>{label}</span><strong className={onClick?"drillable-value":""}>{value}</strong>{note&&<small>{note}</small>}</>;
  return onClick?<button type="button" className="summary-metric drillable text-left" onClick={onClick}>{body}</button>:<div className="summary-metric">{body}</div>;
}

function ConversionRate({label,numerator,denominator,rate}:{label:string;numerator:number;denominator:number;rate:number|null}){
  const width=rate===null?0:Math.min(100,Math.max(0,rate));
  return <div className="conversion-rate"><div><strong>{label}</strong><span>{formatNumber(numerator)} / {formatNumber(denominator)}</span></div><div className="conversion-rate-value"><strong>{rate===null?"—":formatPercent(rate)}</strong><i><b style={{width:String(width)+"%"}}/></i></div></div>;
}

function MilestoneBar({label,value,rate,onClick}:{label:string;value:number;rate:number;onClick:()=>void}){
  return <button type="button" className="milestone-row drillable text-left" onClick={onClick}><div className="milestone-row-head"><strong>{label}</strong><span>{formatNumber(value)} · {formatPercent(rate)}</span></div><div className="milestone-track"><i style={{width:String(Math.min(100,Math.max(0,rate)))+"%"}}/></div></button>;
}

function FlowStep({label,value,note,tone}:{label:string;value:string;note?:string;tone?:"yellow"}){
  return <div className={"acquisition-flow-step "+(tone==="yellow"?"is-yellow":"")}><span>{label}</span><strong>{value}</strong>{note&&<small>{note}</small>}</div>;
}

function EconomicsMetric({label,value,note,onClick}:{label:string;value:string;note:string;onClick?:()=>void}){
  const body=<><span>{label}</span><strong>{value}</strong><small>{note}</small></>;
  return onClick?<button type="button" className="economics-metric drillable text-left" onClick={onClick}>{body}</button>:<div className="economics-metric">{body}</div>;
}

const NEVER_REACHED_STATUSES=new Set(["onbereikbaar","nog geen contact","voicemail ingesproken"]);
const VISITED_NO_OFFER_STATUSES=new Set(["visited offerte to be done"]);

function ActionButton({title,value,detail,onClick}:{title:string;value:string;detail:string;onClick:()=>void}){
  return <button type="button" className="action-card drillable text-left" onClick={onClick}><div><strong>{title}</strong><p>{detail}</p></div><span>{value}</span></button>;
}

function ActionLink({title,value,detail,href}:{title:string;value:string;detail:string;href:string}){
  return <Link href={href} className="action-card drillable"><div><strong>{title}</strong><p>{detail}</p></div><span>{value}</span></Link>;
}

type TrustState="Complete"|"Partial"|"Missing"|"Needs review";
function TrustPanel({title,icon,items}:{title:string;icon:ReactNode;items:Array<{label:string;state:TrustState;detail:string}>}){
  return <Card className="trust-v2-panel"><div className="trust-v2-title">{icon}<strong>{title}</strong></div><div className="trust-v2-list">{items.map(item=><div key={item.label}><div><strong>{item.label}</strong><StatusPill tone={item.state==="Complete"?"good":item.state==="Missing"?"bad":item.state==="Needs review"?"warn":"neutral"}>{item.state}</StatusPill></div><p>{item.detail}</p></div>)}</div></Card>;
}

function trustFromCoverage(label:string,value:number,detail:string){
  const state:TrustState=value>=100?"Complete":value>0?"Partial":"Missing";
  return{label,state,detail};
}
function commercialDetailTrust(kind:string,loaded:number,expected:number){
  const label=kind+" detail coverage";
  if(loaded===0&&expected===0)return{label,state:"Missing" as const,detail:"No "+kind.toLowerCase()+" records available to reconcile."};
  const state:TrustState=loaded>expected?"Needs review":loaded===expected?"Complete":loaded>0?"Partial":"Missing";
  const detail=loaded+" detail rows loaded · "+expected+" rows reported by won-client aggregates.";
  return{label,state,detail};
}
function trustCount(label:string,value:number,detail:string){
  return{label,state:(value===0?"Complete":"Needs review") as TrustState,detail:value===0?"No issue detected.":String(value)+" record(s). "+detail};
}
function trustIntegration(label:string,integration:CompanyDataset["integrations"][number]|undefined){
  if(!integration)return{label,state:"Missing" as TrustState,detail:"Integration is not configured."};
  if(integration.status!=="Connected")return{label,state:"Missing" as TrustState,detail:integration.errorMessage||"Integration is not connected."};
  if(!integration.lastSuccess)return{label,state:"Partial" as TrustState,detail:"Connected, but no successful sync is recorded yet."};
  return{label,state:"Complete" as TrustState,detail:"Last successful sync: "+formatTimestamp(integration.lastSuccess)};
}
function reconciliationTrust(value:ReturnType<typeof buildOverviewAnalytics>["reconciliation"]){
  const ok=(!value.spendComparable||(value.coveredSpendDifference===0&&value.sourceCustomerDifference===0))
    &&value.periodProjectValueDifference===0
    &&value.periodInvoiceValueDifference===0
    &&value.projectValueGap<=0.01;
  return{label:"Reconciliation checks",state:(ok?"Complete":"Needs review") as TrustState,detail:ok?(value.spendComparable?"Source spend and project/invoice aggregates reconcile to their underlying records.":"Project/invoice aggregates reconcile; campaign-level spend is checked against campaign evidence separately."):"At least one reconciliation check is open. Detailed project rows remain authoritative while the client aggregate project-value gap exists."};
}

function managementInsight(analytics:ReturnType<typeof buildOverviewAnalytics>){
  if(analytics.coverage.missingInvoices>0||analytics.coverage.missingProjects>0){
    return "ROBAWS detail coverage is incomplete: "+String(analytics.coverage.loadedInvoices)+" of "+String(analytics.coverage.expectedInvoices)+" invoice rows and "+String(analytics.coverage.loadedProjects)+" of "+String(analytics.coverage.expectedProjects)+" project rows are loaded, so detailed commercial views can be understated.";
  }
  if(analytics.coverage.projectValueGap>0.01){
    return "Project row count is complete, but project value still needs reconciliation: detailed projects total "+formatCurrency(analytics.coverage.loadedProjectValue)+" versus "+formatCurrency(analytics.coverage.clientAggregateProjectValue)+" in the client aggregate. Detailed project rows drive won-value reporting until this is resolved.";
  }
  if(analytics.economics.missingCostSources.length){
    return "Acquisition cost is missing for "+analytics.economics.missingCostSources.join(", ")+"; CAC and cohort cash ROAS are intentionally unavailable for that uncovered spend.";
  }
  if(analytics.business.outstanding>0){
    return formatCurrency(analytics.business.outstanding)+" remains outstanding on invoices dated in the selected calendar period.";
  }
  if(analytics.business.notYetInvoicedPeriodGap>0){
    return "Selected-period won project value exceeds selected-period invoiced value by "+formatCurrency(analytics.business.notYetInvoicedPeriodGap)+". This is an aggregate timing gap, not lost revenue.";
  }
  return "The currently loaded business, acquisition and attribution records reconcile without a supported exception requiring management attention.";
}

function buildSpendEvidence(data:CompanyDataset,sources:SourcePerformanceRow[],sourceFilter:string,campaignFilter:string){
  if(campaignFilter!=="all"){
    const campaign=data.campaigns.find(item=>item.name===campaignFilter);
    const source=sourceFilter==="all"?normalizeAcquisitionSource(campaign?.channel??"Unattributed"):sourceFilter;
    const paid=PAID_ACQUISITION_SOURCES.has(source);
    const spend=campaign&&campaign.spend>0?campaign.spend:null;
    return[{id:"campaign:"+campaignFilter,label:campaignFilter,source,campaign:campaignFilter,spend,state:(paid?(spend===null?"missing":"known"):"not-applicable") as "known"|"missing"|"not-applicable",note:"Campaign spend from the selected reporting period."}];
  }
  return sources.filter(item=>sourceFilter==="all"||item.source===sourceFilter).map(item=>({
    id:"source:"+item.source,label:item.source,source:item.source,spend:item.spend,state:item.costState,note:item.spendNote,
  }));
}

function clientsForRows(data:CompanyDataset,rows:ReturnType<typeof buildOverviewAnalytics>["rows"]){
  const ids=new Set(rows.flatMap(row=>row.leadIds));
  return [...new Map((data.commercialClients??[]).filter(client=>Boolean(client.matchedLeadId&&ids.has(client.matchedLeadId))).map(client=>[client.id,client])).values()];
}

function resolvedClientSource(data:CompanyDataset,client:CommercialClient){
  const manual=manualClientSource(data,client);
  if(manual!==null)return hasSafeAcquisitionSource(manual)?normalizeAcquisitionSource(manual):"";
  if(client.matchedLeadId){
    const lead=data.leads.find(item=>item.id===client.matchedLeadId);
    if(hasSafeAcquisitionSource(lead?.source))return normalizeAcquisitionSource(lead?.source??"");
  }
  return "";
}

function coverageGapClients(data:CompanyDataset){
  const loadedInvoices=new Map<string,number>();
  for(const invoice of data.allCommercialInvoices??[]){
    if(!invoice.externalClientId)continue;
    loadedInvoices.set(invoice.externalClientId,(loadedInvoices.get(invoice.externalClientId)??0)+1);
  }
  const loadedProjects=new Map<string,number>();
  for(const project of data.allCommercialProjects??[]){
    if(!project.externalClientId)continue;
    loadedProjects.set(project.externalClientId,(loadedProjects.get(project.externalClientId)??0)+1);
  }
  return (data.commercialClients??[]).filter(client=>
    (loadedInvoices.get(client.externalId)??0)<client.invoiceCount
    ||(loadedProjects.get(client.externalId)??0)<client.projectCount
  ).sort((a,b)=>b.paidTotal-a.paidTotal||b.invoicedTotal-a.invoicedTotal);
}

function sourceComparator(a:SourcePerformanceRow,b:SourcePerformanceRow,key:SourceSort){
  const nullLast=(left:number|null,right:number|null)=>{
    if(left===null&&right===null)return 0;
    if(left===null)return 1;
    if(right===null)return-1;
    return right-left;
  };
  if(key==="spend")return nullLast(a.spend,b.spend);
  if(key==="customers")return b.sourceKnownClients-a.sourceKnownClients;
  if(key==="cac")return nullLast(a.cac,b.cac);
  if(key==="roas")return nullLast(a.spend?a.sourcePaidValue/a.spend:null,b.spend?b.sourcePaidValue/b.spend:null);
  return b.sourcePaidValue-a.sourcePaidValue;
}

function nullableCurrency(value:number|null){return value===null?"Cost missing":formatCurrency(value)}
function nullableRatio(value:number|null){return value===null?"Cost missing":formatNumber(value)+"×"}
function netInvoice(item:CommercialInvoice){return Math.max(0,item.totalInclVat-item.creditedTotal)}
function monthLabel(value:string){const parsed=new Date(value+"-01T00:00:00Z");return Number.isNaN(parsed.getTime())?value:new Intl.DateTimeFormat("en-BE",{month:"short",year:"numeric",timeZone:"UTC"}).format(parsed)}
function formatTimestamp(value:string){const parsed=new Date(value);return Number.isNaN(parsed.getTime())?value:new Intl.DateTimeFormat("en-BE",{day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Brussels"}).format(parsed)}
