// ===== A types =====
export interface Thread {
  id: string;
  parentId?: string;
  createdAt: number;
  updatedAt: number;
  metadata: Record<string, unknown>;
}
export interface Turn {
  id: string;
  threadId: string;
  index: number;
  startedAt: number;
  endedAt?: number;
  mode: OrchestrationMode;
  contextSnapshot: unknown;
  items: Item[];
}
export interface Item {
  id: string;
  turnId: string;
  kind: 'tool_call' | 'tool_result' | 'thought' | 'message';
  payload: unknown;
  timestamp: number;
}
export type OrchestrationMode = 'react' | 'plan_and_execute' | 'dag';
export interface ForkSpec {
  childThreadId: string;
  inheritPermissions: string[];
  sandboxProfile: string;
  budgetTokens?: number;
}
export interface ThreadManagerState {
  active: Map<string, Thread>;
  turns: Map<string, Turn[]>;
}

// ===== A core =====
function startThread(state: ThreadManagerState, thread: Thread): Thread {
  if (state.active.has(thread.id)) throw new Error('Thread exists');
  state.active.set(thread.id, thread);
  state.turns.set(thread.id, []);
  return thread;
}
function resumeThread(state: ThreadManagerState, threadId: string, mode: OrchestrationMode, ctx: unknown): Turn {
  const thread = state.active.get(threadId);
  if (!thread) throw new Error('Thread not found');
  const turns = state.turns.get(threadId)!;
  const turn: Turn = { id: crypto.randomUUID(), threadId, index: turns.length, startedAt: Date.now(), mode, contextSnapshot: ctx, items: [] };
  turns.push(turn);
  return turn;
}
function forkThread(state: ThreadManagerState, parentId: string, spec: ForkSpec): Thread {
  const parent = state.active.get(parentId);
  if (!parent) throw new Error('Parent not found');
  const child: Thread = { id: spec.childThreadId, parentId, createdAt: Date.now(), updatedAt: Date.now(), metadata: { ...parent.metadata, forkedFrom: parentId, permissions: spec.inheritPermissions, sandbox: spec.sandboxProfile } };
  if (spec.budgetTokens) child.metadata.budgetTokens = spec.budgetTokens;
  return startThread(state, child);
}
function interruptThread(state: ThreadManagerState, threadId: string): Turn | null {
  const turns = state.turns.get(threadId);
  if (!turns?.length) return null;
  const current = turns[turns.length - 1];
  if (!current.endedAt) current.endedAt = Date.now();
  return current;
}
function steerThread(state: ThreadManagerState, threadId: string, newCtx: unknown): Turn {
  const turn = interruptThread(state, threadId);
  if (!turn) throw new Error('No active turn');
  return resumeThread(state, threadId, turn.mode, newCtx);
}
function advanceOrchestration(turn: Turn, step: (ctx: unknown) => Promise<{ nextCtx: unknown; done: boolean; items: Item[] }>): Promise<Turn> {
  return (async () => {
    let ctx = turn.contextSnapshot;
    while (true) {
      const { nextCtx, done, items } = await step(ctx);
      turn.items.push(...items);
      ctx = nextCtx;
      if (done) break;
    }
    turn.endedAt = Date.now();
    turn.contextSnapshot = ctx;
    return turn;
  })();
}
function topoSortDAG(nodes: string[], edges: [string, string][]): string[] {
  const adj = new Map<string, string[]>();
  const indeg = new Map<string, number>();
  nodes.forEach(n => { adj.set(n, []); indeg.set(n, 0); });
  for (const [u, v] of edges) { adj.get(u)!.push(v); indeg.set(v, indeg.get(v)! + 1); }
  const q = nodes.filter(n => indeg.get(n)! === 0);
  const order: string[] = [];
  while (q.length) {
    const u = q.shift()!;
    order.push(u);
    for (const v of adj.get(u)!) { const nv = indeg.get(v)! - 1; indeg.set(v, nv); if (nv === 0) q.push(v); }
  }
  if (order.length !== nodes.length) throw new Error('Cycle detected');
  return order;
}

// ===== B types =====
export interface ResourceDescriptor { kind:"system"|"agents"|"skill"|"exemplar"; path:string; content:string; tokens:number; sourceHash:string; }
export interface ResourceBundle { system:string; agents:string; skills:ResourceDescriptor[]; exemplars:ResourceDescriptor[]; totalTokens:number; provenance:Map<string,string>; }
export type MemoryTier = "procedural"|"semantic"|"episodic";
export interface WriteGateVerdict { allow:boolean; tier:MemoryTier; reason:string; mergedWith?:string; }
export interface MemoryConflict { existing:string; incoming:string; tier:MemoryTier; resolution:"keep-existing"|"replace"|"merge"; }
export interface RetrievalBudget { maxTokens:number; tierWeights:Record<MemoryTier,number>; }

// ===== B core =====
const MAX_BUNDLE_TOKENS=8000;
const TIER_WEIGHTS:Record<MemoryTier,number>={procedural:0.5,semantic:0.3,episodic:0.2};

function assemble(descriptors:ResourceDescriptor[]):ResourceBundle {
  const sorted=[...descriptors].sort((a,b)=>a.kind.localeCompare(b.kind)||a.path.localeCompare(b.path));
  let total=0; const skills:ResourceDescriptor[]=[]; const exemplars:ResourceDescriptor[]=[];
  let system="", agents="";
  for(const d of sorted){
    if(total+d.tokens>MAX_BUNDLE_TOKENS) break;
    total+=d.tokens;
    switch(d.kind){case"system":system=d.content;break;case"agents":agents=d.content;break;case"skill":skills.push(d);break;case"exemplar":exemplars.push(d);break;}
  }
  const provenance=new Map<string,string>();
  for(const d of [...skills,...exemplars]) provenance.set(d.sourceHash,d.path);
  return {system,agents,skills,exemplars,totalTokens:total,provenance};
}

function writeGate(observation:string, existing:Map<string,string>, tier:MemoryTier):WriteGateVerdict {
  const key=hash(observation);
  if(existing.has(key)) return {allow:false,tier,reason:"duplicate",mergedWith:key};
  if(observation.length<20) return {allow:false,tier,reason:"too-short"};
  if(tier==="semantic"&&!isStableFact(observation)) return {allow:false,tier,reason:"not-stable"};
  if(tier==="procedural"&&!isProcedure(observation)) return {allow:false,tier,reason:"not-procedure"};
  return {allow:true,tier,reason:"accepted"};
}

function distill(observations:string[]):string {
  const freq=new Map<string,number>();
  for(const o of observations) for(const w of tokenize(o)) freq.set(w,(freq.get(w)||0)+1);
  const stable=[...freq.entries()].filter(([,c])=>c>=3).map(([w])=>w).join(" ");
  return stable.slice(0,500);
}

function resolveConflict(conflict:MemoryConflict):MemoryConflict {
  if(conflict.existing===conflict.incoming) return {...conflict,resolution:"keep-existing"};
  const existingHash=hash(conflict.existing), incomingHash=hash(conflict.incoming);
  if(existingHash<incomingHash) return {...conflict,resolution:"keep-existing"};
  return {...conflict,resolution:"replace"};
}

function retrieveWithBudget(query:string, store:Map<MemoryTier,string[]>, budget:RetrievalBudget):string[] {
  const results:string[]=[]; let used=0;
  for(const tier of ["procedural","semantic","episodic"] as MemoryTier[]){
    const limit=Math.floor(budget.maxTokens*budget.tierWeights[tier]);
    for(const mem of store.get(tier)||[]){
      if(used+mem.length>limit) break;
      if(relevance(query,mem)>0.3){results.push(mem); used+=mem.length;}
    }
  }
  return results;
}

function hash(s:string):string{let h=0;for(let i=0;i<s.length;i++){h=Math.imul(31,h)+s.charCodeAt(i)|0}return h.toString(36)}
function isStableFact(s:string):boolean{return /^(用户|偏好|配置|规则|约束)/.test(s)}
function isProcedure(s:string):boolean{return /^(步骤|流程|技能|方法|算法)/.test(s)}
function tokenize(s:string):string[]{return s.toLowerCase().match(/\w+/g)||[]}
function relevance(q:string,m:string):number{const qt=tokenize(q),mt=tokenize(m);let c=0;for(const t of qt) if(mt.includes(t)) c++;return c/Math.max(qt.length,1)}

export {startThread,resumeThread,forkThread,interruptThread,steerThread,advanceOrchestration,topoSortDAG,assemble,writeGate,distill,resolveConflict,retrieveWithBudget,hash,isStableFact,isProcedure};