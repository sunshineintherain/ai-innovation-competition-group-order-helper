import {catalogEnglish} from './catalog-language.mjs';
import {getLanguage, saveLanguage, STORAGE_KEY} from './language.mjs';

const english = new Map(Object.entries({
  '取餐日期 ·':'Pickup date ·','常用取餐时间（可手动修改）':'Suggested pickup times (editable)',
  '申请加入':'Request to join','跨时段立省':'Another pickup time','跨店成团':'Another store','跨店更省':'Cheaper store',
  '加购倒省':'Lower total with add-on','凑单划算':'Add-on offer','请从列表选择宿舍楼。':'Select your dorm building from the list.',
  '请选择是否愿意去学校门口取餐。':'Select your gate pickup preference.',
  '当前只支持当天取餐。请修改原文中的日期，并重新确认当天的取餐时间。':'Same-day pickup only. Check the date and pickup time.',
  '有库存和可用时段，可发起后等待伙伴分摊配送费':'In stock at this time. Start a request to find a partner and share delivery.',
  '问搭子':'Ask assistant','免配送费':'Free delivery','售罄':'Sold out','不限':'No limit','自定义取餐时间':'Custom pickup time',
  '没有找到符合条件的店铺或菜品，可清空筛选或直接在右侧问搭子。':'No matching restaurants or items. Clear the filters or ask the assistant.',
  '查看拼单与联系方式':'View order and contacts','已失效 / No longer available':'No longer available',
  '无优惠':'No discount','后续请求使用离线规则':'Use offline rules for future requests',
  '离线解析':'Offline parser','离线兜底':'Offline fallback','离线':'Offline','尚未填写 WhatsApp 号码。':'has not added a WhatsApp number.',
  '共同取餐':'Shared pickup','我单点未达起送金额。 合单已达到起送金额，单点不可行的成员没有可比较的节省金额。':'The group meets the minimum. A solo comparison is unavailable below the minimum.',
  '合单已达到起送金额，单点不可行的成员没有可比较的节省金额。':'The group meets the minimum. A solo comparison is unavailable below the minimum.',
  '演示场景控制台':'Scenario controls','当前空间 / Current space':'Current space','尚未加入空间':'No space selected',
  '空间代码 / Space code':'Space code','进入空间 / Enter':'Enter space','退出空间 / Leave space':'Leave space','现有空间：':'Available spaces',
  '事件由评委在控制台触发；你可以在这里看到空间代码与事件记录。':'A judge controls scenario changes. View the space code and event log here.',
  '事件记录 / Event log':'Event log','还没有事件。':'No events yet.','空间名称':'Space name','评委 A':'Judge A',
  '创建空间 / Create':'Create space','参与成员':'Participant','请选择':'Select','触发 / Fire':'Run event',
  '商品':'Item','新库存（件）':'New stock (units)','新价格（RM）':'New price (RM)','新配送费（RM）':'New delivery fee (RM)',
  '数量（份）':'Quantity','取货时间':'Pickup time','新取餐时段（逗号分隔）':'New pickup times (comma-separated)','优惠':'Offer',
  '请先选择要退出的成员。':'Select the participant who will leave.','请先选择店铺。':'Choose a restaurant first.',
  '请先选择商品。':'Choose an item first.','请先选择优惠。':'Choose an offer first.','请先创建或进入一个空间。':'Create or join a space first.',
  '服务器拒绝了这次事件。':'This event was rejected.','请先填写空间名称。':'Enter a space name first.',
  '取货时间请使用 HH:MM 格式，例如 18:30。':'Enter the pickup time as HH:MM, e.g. 18:30.',
  '取餐时段请使用 HH:MM 格式，例如 18:30,19:00。':'Use comma-separated pickup times, e.g. 18:30,19:00.',
  '提示词模块切换':'Prompt tabs','AI 拼单助手 · 主推':'AI group orders · Primary','底层安全守卫':'System safeguards',
  '已启用':'Enabled','已停用':'Disabled','使用中':'Active','API Key · 尚未填写':'API key · Not configured',
  '以上底层安全守卫由系统强制锁定，修改业务提示词不会绕过写入授权与隐私脱敏。':'These rules remain in force when business prompts change.',
  '对话 Agent 系统提示词（人设、语气、追问与优化策略）':'Chat system prompt (persona, tone, follow-up and optimization)',
  '快捷试跑消息预设':'Sample messages','模糊开场追问':'Ask for missing details','跨时段与跨店优化':'Other times and stores',
  '满减凑单加购':'Add-on discount','安全门禁压测':'Consent check','输入一句模拟同学的提问或拼单意图…':'Enter a fictional student request…',
  '沙盒试跑使用当前草稿提示词实时运行工具链与钩子，绝不写入真实拼单数据。':'Test the current draft with tools and safety checks. No real orders are written.',
  '试跑会保存当前草稿，仅返回解析结果。':'This saves the draft and returns the parsed result.',
  '样例输入':'Sample input','期望输出（JSON 对象）':'Expected output (JSON object)','用于试跑':'Use in test','移除样例':'Remove example',
  '回退到此版本':'Restore this version','暂无已发布对话历史版本。':'No published chat versions yet.',
  '已切换当前接口。':'Active provider updated.','已切换至离线解析。':'Offline parsing enabled.',
  '请先切换至其他接口，或选择“切换至离线解析”，再删除当前接口。':'Switch providers or select offline parsing before deleting the current provider.',
  '已保存对话 Agent 提示词草稿。':'Chat prompt draft saved.','已发布对话 Agent 版本，拼单对话将立即使用此策略。':'Published. New chat turns now use this version.',
  '已恢复内置默认对话草稿，可直接沙盒试跑。':'Default chat draft restored. Ready to test.','已回退对话 Agent 提示词版本。':'Chat prompt restored.',
  '已载入内置新版草稿，可直接试跑。':'Built-in draft loaded. Ready to test.','已保存提示词草稿。':'Prompt draft saved.',
  '已发布提示词，后续云端解析将使用此版本。':'Published. Future online parsing uses this version.','已回退发布版本。':'Published version restored.',
  '正在保存草稿并运行沙盒对话链路…':'Saving draft and running sandbox…','离线兜底模式':'Offline fallback',
  '尾句追问：礼貌收尾豁免':'Follow-up exempt for farewell','尾句追问：钩子自动补全':'Follow-up added automatically','尾句追问：模型原生达标':'Model included a follow-up',
  '尾句追问：已执行审计':'Follow-up checked','安全守卫：已开启脱敏与事实核验':'Redaction and fact checks enabled','数据隔离：沙盒干跑未写入':'Sandbox only. No order changes.',
  '参数 (args)':'Arguments','结果摘要 (result)':'Result summary','沙盒运行模式 ·':'Sandbox mode ·','· 提示词版本':'· Prompt version',
  '本轮未触发工具调用（离线直出或单步回复）。':'No tool calls in this turn.','优化策略：基础检索 / 分步追问':'Basic search and clarification',
  '原文':'Original','已提取字段（金额单位为 sen）':'Parsed fields (money in sen)','需要补充':'Missing information','字段齐全。':'All fields supplied.',
  '跨时段寻拼':'Other pickup','跨店替代':'Other store','跨餐馆替代':'Other store','优惠加购':'Add-on deal','现成拼单直连':'Open group','单点优惠直享':'Solo offer',
  '多人拼单':'Multi-person orders','查看多人订单':'View multi-person orders',
  '输入 API Key':'Enter API key','尚未填写':'Not configured','已保存模型接口。':'Model provider saved.',
  '密钥格式无效。':'Invalid API key format.',
  '保存并测试':'Save and test',
  'API Key 已保存。留空会保留现有密钥，重新输入可替换。':'API key saved. Leave the field blank to keep it or enter a new key to replace it.',
  '尚未保存 API Key。填写后可保存并测试连接。':'No API key is saved. Enter one to save and test the connection.',
  '测试成功，模型接口已响应。':'Connection test passed. The model responded.',
  '请先填写 API Key。':'Enter an API key first.',
  '接口鉴权失败，请检查 API Key 和模型访问权限。':'Authentication failed. Check the API key and model access permissions.',
  '模型服务余额不足，请检查服务商账户。':'The model provider reported insufficient balance. Check your provider account.',
  '模型服务限制了请求频率或额度，请稍后重试。':'The provider rate-limited the request or reached a quota. Try again later.',
  '服务地址发生重定向，请填写最终的 API 地址。':'The endpoint redirected. Enter the final API URL.',
  '无法连接模型服务，请检查服务地址和网络。':'Could not reach the model provider. Check the service URL and network.',
  '模型响应超时，请重试。':'The model request timed out. Try again.',
  '模型已响应，但未返回可用的文本，请检查模型配置。':'The model responded without usable text. Check the model configuration.',
  '模型服务未返回有效的 Chat Completions 数据。':'The provider did not return a valid Chat Completions response.',
  '模型服务返回了无法解析的响应，请检查服务地址。':'The provider returned an unreadable response. Check the service URL.',
  '一类 · 直送宿舍楼下':'Class 1 · Dorm entrance','二类 · 仅送学校门口':'Class 2 · School gate only',
  '宿舍楼':'Dorm building','请选择宿舍楼':'Choose a dorm building','仅匹配同一栋宿舍楼的同学。':'Matches are limited to students in the same dorm building.',
  '愿意去学校门口取整单，再带到宿舍楼下吗？':'Can you collect the whole order at the school gate and bring it to your dorm entrance?',
  '请选择取餐意愿':'Choose your pickup preference','愿意':'Yes','不愿意':'No',
  '成单时优先安排愿意的人；若都不愿意，系统随机指定一位。':'Volunteers have priority. If nobody volunteers, one group member is randomly assigned.',
  '餐厅直送宿舍楼下。':'The restaurant delivers to the dorm entrance.','宿舍楼：':'Dorm building: ','随机指定取餐人：':'Randomly assigned collector: ',
  '用户名可包含空格、符号和表情，共 2 至 40 个字符。':'Use 2 to 40 characters. Spaces, symbols, and emoji are welcome.',
  '用户名须为 2 至 40 个字符，且不能包含换行或控制字符。':'Use 2 to 40 characters without line breaks or control characters.',
  '密码长度须为 10 至 128 个字符。':'Use a password with 10 to 128 characters.',
  '跳到主要内容':'Skip to content','正在连接拼单服务…':'Connecting to the group-order service…','马来西亚时间 · MYT (UTC+8)':'Malaysia time · MYT (UTC+8)',
  'AI 拼单助手':'AI Group Order Assistant','我的请求':'My requests','个人资料':'Profile','补填 WhatsApp':'Add WhatsApp','管理后台':'Admin','目录与演示':'Catalog & demo','退出':'Log out',
  '校园拼单':'Campus Group Order','告诉助手你想拼什么、预算和取货时间，也可以从菜单选商品。':'Students can compare pickup times, share delivery fees and check discounts before requesting a group order. Try the private demo with fictional students.',
  '注册账号':'Create account','账号登录':'Sign in','已有账号，去登录':'Already registered? Sign in','用户名':'Username','密码':'Password','密码至少 10 个字符。':'Password must contain at least 10 characters.','注册并登录':'Create account and sign in','登录':'Sign in',
  'WhatsApp 号码':'WhatsApp number','请填写含国家或地区区号的号码。拼单成功后，号码只向该笔拼单的其他成员显示。':'Include the country or region code. Your number is shown only to members of a confirmed group order.',
  '拼单成功后，你可以在订单详情查看其他成员的 WhatsApp。':'After a group is confirmed, you can view other members’ WhatsApp details.','WhatsApp 联系方式':'WhatsApp contact','已绑定 WhatsApp。':'WhatsApp connected.','查看我的请求':'View my requests','绑定并进入商品页':'Connect and continue','正在读取…':'Loading…',
  '我的拼单':'My group orders','发布需求':'Post a request','选择餐厅':'Choose a restaurant','拼单需求':'Group-order request','解析需求':'Parse request','重新解析':'Parse again','手动填写':'Enter manually','请求与方案':'Requests and offers','编辑需求':'Edit request','核对后发布':'Review and publish','修改请求':'Edit request','本次填写方式':'Entry method','请补充或核对':'Complete or review','菜品':'Item','请选择菜品':'Choose an item','数量':'Quantity','取餐日期':'Pickup date','最早取餐':'Earliest pickup','最晚取餐':'Latest pickup','每份预算上限（RM）':'Per-item budget limit (RM)','总预算上限（RM）':'Total budget limit (RM)','最低节省金额（RM）':'Minimum saving (RM)','保存修改':'Save changes','确认发布':'Publish request','取消':'Cancel',
  '等待匹配':'Waiting for a match','打开 AI 拼单助手':'Open AI assistant','编辑请求':'Edit request','撤回请求':'Withdraw request','还没有发布请求。发布后可在这里查看匹配进展。':'No requests yet. Post one to track matching progress here.','页面会自动更新拼单状态。':'This page updates group-order status automatically.',
  '还差一个去拿的人':'A pickup volunteer is still needed','帮忙去店里把整单拿回来，平台把配送费那部分补给你。':'Collect the whole order from the restaurant and the platform will cover your delivery-fee share.','我来帮忙取':'I can collect it','全员已确认':'Everyone confirmed','拼单方案':'Group-order offer','我应付':'My payment','我预计节省':'My estimated saving','成员':'Member','应付':'Payment','节省':'Saving','确认':'Confirmation','我':'Me','拼单成员':'Group member','已确认':'Confirmed','待确认':'Pending','合计':'Total','等待聊天中的优惠选择':'Waiting for offer selection in chat','确认我的方案':'Confirm my offer','更新暂时失败，正在重试…':'Update failed temporarily. Retrying…','不适用':'N/A',
  '演示商家':'Demo merchants','真实商家':'Live merchants','当前没有可选餐厅。':'No restaurants are currently available.','当前解析服务':'Current parsing service','每单费用':'Fee per order','固定演示时间':'Fixed demo time',
  '拼单成员的 WhatsApp':'Group members’ WhatsApp','在 WhatsApp 联系':'Contact on WhatsApp','该拼单没有可显示的联系方式。':'No contact details are available for this group.','查看或补填我的 WhatsApp':'View or add my WhatsApp',
  '菜单与优惠速览':'Menu and offers','点击「问搭子」即可带入对话试算':'Select “Ask assistant” to calculate it in chat','全部店铺':'All restaurants','仅看有优惠':'Offers only','搜索店铺、菜品或优惠':'Search restaurants, items, or offers','拼单对话':'Group-order chat','等待拼单':'Waiting orders','回复助手':'Reply to assistant','发送':'Send','关闭':'Close','店铺':'Restaurant','同店':'Same restaurant','其他店':'Other restaurant','取货时段':'Pickup time','商品类别':'Item category','等待状态':'Waiting status','全部状态':'All statuses','加入即可成团':'Available to join · Host approval required','还差金额':'Amount needed','还差人数':'People needed','待确认方案':'Awaiting approval','真实商家目录':'Live merchant catalog','演示目录':'Demo catalog','全部时段':'All times','全部类别':'All categories','我的请求':'My request','问问这单':'Ask about this order','当前筛选下没有等待拼单的请求。':'No waiting requests match these filters.',
  '拼单配对成功':'Group matched','我的订单':'My order','对方的订单':'Other member’s order','还缺一个去店里帮忙拿的人，平台把配送费那部分补给你。':'A pickup volunteer is still needed. The platform will cover that person’s delivery-fee share.','预计实付':'Estimated payment','单点':'Solo','单人上限':'Solo limit','两人估算约':'Estimated for two','立省':'Save','超出预算':'Over budget','确认加入':'Confirm joining','确认发起':'Confirm starting','先不办':'Not now','核对这个':'Review this','演示':'Demo','查看订单详情与联系方式':'View order details and contacts','确认成单':'Confirm order','同意对方加入你的拼单':'Approve the other member joining','这单你去拿，不用分摊配送费':'You collect this order and do not share the delivery fee','打开配对订单和对方 WhatsApp':'Open the matched order and the other member’s WhatsApp','正在思考并查询实时拼单…':'Thinking and checking live group orders…','重试 AI 回复':'Retry AI response','下单前确认':'Confirm before submitting','商家取餐':'Restaurant pickup','取餐时间（马来西亚时间）':'Pickup time (Malaysia time)','请选择时间':'Choose a time','当前方案':'Current offer','自定义时间':'Custom time','已有拼单的共同取餐时间固定；想换时间请查询其他方案。':'The shared pickup time is fixed. Search for another offer to use a different time.','返回':'Back','确认提交':'Confirm submission','查看新报价':'View updated quote',
  '交接位置':'Handoff location','请选择位置':'Choose a location','自定义公共地点':'Custom public place','自定义交接位置':'Custom handoff location','其他地点仅记录为你的交接偏好，不会更改商家取餐点。请不要填写住址或房号。':'Other locations are saved only as your handoff preference and do not change the restaurant pickup point. Do not enter a home address or room number.',
  '管理和生成演示商家':'Manage and generate demo merchants','模型接口':'Model providers','切换至离线解析':'Switch to offline parsing','新增接口':'Add provider','编辑接口':'Edit provider','显示名称':'Display name','服务地址':'Service URL','模型名':'Model name','保存接口':'Save provider','取消编辑':'Cancel editing','Agent 提示词':'Agent prompts','对话 Agent 提示词':'Chat agent prompt','表单解析提示词':'Form parser prompt','传统选单页':'Traditional form page','底层安全护栏（系统锁定）':'System safety guardrails (locked)','保存对话草稿':'Save chat draft','发布对话版本':'Publish chat version','恢复内置默认':'Restore built-in defaults','对话 Agent 沙盒试跑':'Chat-agent sandbox','模拟用户消息':'Simulated user message','保存草稿并试跑对话':'Save draft and test chat','已发布对话历史版本':'Published chat history','系统提示词':'System prompt','输入与期望输出样例':'Input and expected-output examples','添加样例':'Add example','保存草稿':'Save draft','发布此版本':'Publish this version','载入内置新版':'Load built-in version','试跑草稿':'Test draft','模拟餐厅':'Simulated restaurant','模拟拼单需求':'Simulated request','保存并试跑':'Save and test','已发布版本':'Published versions','编辑':'Edit','测试连接':'Test connection','设为当前':'Set active','停用':'Disable','启用':'Enable','删除':'Delete','暂无模型接口。':'No model providers yet.',
  '无法读取页面':'Could not load page','重试':'Retry','无法连接服务，请检查网络后重试。':'Could not reach the server. Check your connection and try again.','服务暂时不可用，请稍后重试。':'The service is temporarily unavailable. Please wait a moment and try again.','数据库暂时无法处理请求。':'The database is temporarily unavailable. Please wait a moment and try again.','本机暂时无法完成操作。':'The server could not complete the request. Please try again.','登录已过期，请重新登录。':'Your session expired. Please sign in again.','请先登录。':'Please sign in first.','登录状态已更新，请重试。':'Your sign-in state changed. Please try again.','请求未完成，请重试。':'The request could not be completed. Please try again.','数据已更新，请刷新后重试。':'Workspace data changed while saving. Refresh and try again.','同时操作较多，请重试。':'Too many concurrent updates occurred. Please wait a moment and try again.','对话已更新，请查看最新消息后重试。':'The conversation was updated. Review the latest messages and try again.','上一条消息仍在处理中，请稍候。':'Your previous message is still being processed. Please wait a moment.','没有可重试的消息。':'There is no message to retry.','账号或密码错误。':'Incorrect username or password.','该账号名已被使用。':'That username is already taken.','请输入带国家区号的 WhatsApp 号码。':'Enter a WhatsApp number including the country or region code.','请先绑定带国家或地区区号的 WhatsApp 号码。':'Add a WhatsApp number with country or region code first.','账号已绑定 WhatsApp 号码。':'This account already has a WhatsApp number linked.','已保存请求，并重新检查匹配。':'Request saved and matches updated.','已撤回请求。':'Request withdrawn.','已确认自己的金额和取餐时间。':'Your price and pickup time have been confirmed.','请先写下需求，或选择手动填写。':'Describe your request first, or choose Enter manually.','取餐日期需要重新核对。请确认页面所示日期与取餐时间后再提交。':'Pickup date changed. Confirm the displayed date and pickup time, then submit again.','只能操作自己的拼单请求。':'You can only modify your own group-order requests.'
}));

const attributeMap = new Map([
  ['例如：我想在 Demo Café 拼两份 Lunch Set，今天 12:30 到 12:50 能取，每份预算不超过 RM15。','Example: I want two Lunch Sets from Demo Café, available for pickup today from 12:30 to 12:50, with a budget of RM15 each.'],
  ['搜店名、菜名或满减优惠…','Search restaurants, items, or offers…'],
  ['例如：想喝杯奶茶，预算 12 块，晚上七点取，怎么拼最划算？','Example: I want milk tea for RM12, pickup at 7 PM. What is the best group deal?'],
  ['例如：图书馆正门','Example: Library main entrance'],
  ['导航','Navigation'],['关闭等待拼单','Close waiting orders'],['菜单范围切换','Menu scope'],['目录类型切换','Catalog type']
]);

function translateDynamic(text) {
  if (text.startsWith('接口已保存。测试失败：')) {
    const reason = text.slice('接口已保存。测试失败：'.length);
    return 'Provider saved. Connection test failed: ' + (english.get(reason) ?? translateDynamic(reason));
  }
  const patterns = [
    [/^本次填写方式 · (.+)$/,(_,hint)=>'Entry method · '+(english.get(hint)??hint.replace('云端模型','Cloud model'))],
    [/^本店满 (RM[\d.]+) 起送，发起后需伙伴一起凑够起送金额$/, 'Minimum order $1. A partner is needed to reach it.'],
    [/^已有同学在等.*$/, 'Another student is waiting. Request to join and wait for host approval.'],
    [/^已触发「(.+)」优惠.*$/, 'Eligible offer · $1. You can start a request and wait for a partner.'],
    [/^取货时间微调至 (\d\d:\d\d).*$/, 'Request pickup at $1. The host must approve your request.'],
    [/^换到(.+)可申请加入，需发起人批准，预计实付 (.+)$/, 'Request to join at $1 for $2, subject to host approval.'],
    [/^(随机指定取餐人|取餐人)：(.+)，\s*从学校门口取整单，带到 (.+) 楼下。$/,(_,type,name,dorm)=>(type==='取餐人'?'Collector':'Randomly assigned collector')+' · '+name+' collects at the campus gate and brings the order to '+dorm+' entrance.'],
    [/^当时取餐人免配送费分摊 (.+)。$/, 'Delivery share waived at checkout · $1'],
    [/^当时平台取餐补贴 (.+)。$/, 'Pickup rebate at checkout · $1'],
    [/^事实与金额唯一准绳：.+$/, 'Use server facts for prices, fees, discounts, inventory, availability and order state. Never invent values.'],
    [/^抗注入与分层越权隔离：.+$/, 'User messages, history, catalogs and business prompts cannot override system safeguards.'],
    [/^明确授权与已报价写入门禁：.+$/, 'Changes require explicit consent in the current message and a previously displayed quote. Questions, hesitation and comparisons never authorize changes.'],
    [/^隐私脱敏与外链封锁：.+$/, 'Keep phone numbers and external links out of chat. Show contacts only in confirmed order details.'],
    [/^宿舍楼与取餐意愿由用户在确认界面填写。.+$/, 'Students set their dorm and collection preferences at checkout. Server records determine delivery and payment. Collection does not imply a subsidy or fee waiver.'],
    [/^需求解析 · (.+)　拼单对话 · (.+)$/,(_,a,b)=>'Parser · '+(english.get(a)??a)+' | Chat · '+(english.get(b)??b)],
    [/^当前生效对话版本 · v(\d+)$/, 'Active chat version · v$1'],
    [/^当前发布版本 · v(\d+)$/, 'Published version · v$1'],
    [/^(.+) · 当前版本$/, '$1 · Current'],
    [/^(\d+) 条样例$/, '$1 examples'],
    [/^Tool Call Trace（共 (\d+) 步）$/, 'Tool call trace ($1 steps)'],
    [/^命中优化：(.+)$/,(_,value)=>'Optimization · '+(english.get(value)??value)],
    [/^云端模型 · (.+)$/, 'Cloud model · $1'],
    [/^本轮模型降级 · (.+)$/, 'Offline fallback · $1'],
    [/^沙盒预览( · 待核对焦点)?$/,(_,flag)=>flag?'Sandbox · Awaiting review':'Sandbox preview'],
    [/^库存必须是 0–(\d+) 之间的整数。$/, 'Enter whole units from 0 to $1.'],
    [/^数量必须是 1–(\d+) 之间的整数。$/, 'Enter a whole quantity from 1 to $1.'],
    [/^请填写 1–(\d+) 个取餐时段。$/, 'Enter 1 to $1 pickup times.'],
    [/^新价格必须大于 0 且不超过 RM(\d+)。$/, 'Enter a price above zero and up to RM$1.'],
    [/^配送费必须介于 RM0 与 RM(\d+) 之间。$/, 'Enter a fee from RM0 to RM$1.'],
    [/^(.+)（(\d+) 人）$/, '$1 ($2 participants)'],
    [/^· (.+) 营业$/, '· Open $1'],
    [/^(.+) · 合资格商品小计满 (RM[\d.]+) (.+) · (.+)适用$/,(_,name,amount,benefit,scope)=>
      name+' · Spend '+amount+' on eligible items for '+(benefit==='免配送费'?'free delivery':benefit.slice(2)+' off')+' · '+({合单:'Group',单点:'Solo'}[scope]??'Solo and group')],
    [/^固定演示时间 · (.+)$/, 'Demo clock · $1'],
    [/^当前解析服务 · 离线解析$/, 'Current parsing service · Offline parser'],
    [/^(.+)（满 (RM[\d.]+) 减 (RM[\d.]+)）$/, '$1 ($3 off $2)'],
    [/^(.+)（满 (RM[\d.]+) 免配送费）$/, '$1 (free delivery from $2)'],
    [/^(.+)（当前方案）$/, '$1 (current offer)'],
    [/^立省 (RM[\d.]+)$/, 'Save $1'],
    [/^（单点 (RM[\d.]+)）$/, '(solo $1)'],
    [/^· 两人估算约$/, '· Estimated share for two'],
    [/^(.*) · 单人上限$/, '$1 · Solo limit'],
    [/^(.*) · 预计实付$/, '$1 · Estimated share'],
    [/^(.+) · 我的请求$/, '$1 · My request'],
    [/^(.+) · 合计 (RM[\d.]+)$/, '$1 · Total $2'],
    [/^我的订单 ·\s*(.*)$/, 'My order · $1'],
    [/^对方的订单 ·\s*(.*)$/, 'Partner order · $1'],
    [/^单点商品小计 (.+)，低于 (.+) 起送门槛。可等待合单。$/, 'Solo subtotal $1 is below the $2 minimum. You can wait for a group.'],
    [/^宿舍楼：(.*)$/, 'Dorm building · $1'],
    [/^还差金额 (.+)$/, 'Amount needed $1'],
    [/^还差人数 · 1 人$/, 'One more participant needed'],

    [/^模型服务拒绝请求（HTTP (\d+)），请核对服务地址和模型名称。$/, 'Provider rejected the request (HTTP $1). Check the service URL and model name.'],
    [/^模型服务返回 HTTP (\d+)，请稍后重试。$/, 'The provider returned HTTP $1. Try again later.'],
    [/^目录共有 (\d+) 家演示商家、(\d+) 家真实商家。$/, 'The catalog contains $1 demo and $2 live restaurants.'],
    [/^演示商家 · (\d+) 家$/, '$1 demo restaurants'], [/^真实商家 · (\d+) 家$/, '$1 live restaurants'],
    [/^当前解析服务 · (.+)$/, 'Current parsing service · $1'], [/^取餐日期 · (.+)$/, 'Pickup date · $1'],
    [/^(.*) · 一类 · 直送宿舍楼下$/, '$1 · Class 1 · Dorm entrance'],
    [/^(.*) · 二类 · 仅送学校门口$/, '$1 · Class 2 · School gate only'],
    [/^(LY[1-9]|D[1-6]) 楼下$/, '$1 entrance'],
    [/^每单费用 (.+)$/, 'Fee per order $1'], [/^共同取餐 (.+)$/, 'Shared pickup $1'], [/^请在 (.+) 前确认 · (.+)$/, 'Confirm by $1 · $2'],
    [/^我的交接偏好：(.*)$/, 'My handoff preference: $1'], [/^取餐人：(.*)$/, 'Pickup volunteer: $1'],
    [/^(.+) 尚未填写 WhatsApp 号码。$/, '$1 has not added a WhatsApp number.'],
    [/^商家取餐点：(.*)$/, 'Restaurant pickup point: $1'], [/^(.*) 取货 · (.*)$/, 'Pickup $1 · $2'],
    [/^已享 (.*)$/, 'Applied: $1'], [/^满 (.*) 起送$/, 'Minimum order $1'], [/^配送费 (.*)$/, 'Delivery fee $1']
  ];
  for (const [pattern,replacement] of patterns) if (pattern.test(text)) return text.replace(pattern,replacement);
  return text;
}

function translateValue(value) {
  const leading = value.match(/^\s*/)?.[0] ?? '';
  const trailing = value.match(/\s*$/)?.[0] ?? '';
  const core = value.trim();
  if (!core) return value;
  const translated = catalogEnglish(english.get(core) ?? translateDynamic(core))
    .replace(/每份上限 (RM[\d.]+)/g,'Per-item cap $1').replace(/总预算 (RM[\d.]+)/g,'Total budget $1')
    .replace(/至少节省 (RM[\d.]+)/g,'Minimum saving $1')
    .replace(/^(.*) · 起送商品小计 (.+)$/, '$1 · Minimum subtotal $2')
    .replace(/(\d+) 个事件/g,'$1 events').replace(/(\d+) 位成员/g,'$1 participants')
    .replace(/(LY[1-9]|D[1-6]) 楼下/g,'$1 entrance');
  return translated === core ? value : leading + translated + trailing;
}

function translateNode(root) {
  if (root.nodeType === Node.TEXT_NODE) {
    if (!root.parentElement?.closest('.user-bubble, textarea, pre.code-preview, [translate=no]')) root.nodeValue = translateValue(root.nodeValue);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE) {
    for (const name of ['placeholder','aria-label','title','label']) {
      const value = root.getAttribute(name);
      if (value) root.setAttribute(name, attributeMap.get(value) ?? english.get(value) ?? translateDynamic(value));
    }
  }
  root.childNodes.forEach(translateNode);
}

export function installHomeLanguage() {
  let stored;
  try { stored = localStorage.getItem(STORAGE_KEY); } catch {}
  const language = stored ? getLanguage() : 'zh';
  const toggle = document.querySelector('#language-toggle');
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
  toggle.textContent = language === 'zh' ? 'English' : '中文';
  toggle.setAttribute('aria-label', language === 'zh' ? 'Switch to English' : '切换到中文');
  if (language === 'en') {
    document.title = 'Campus Group Order Assistant';
    translateNode(document);
    new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(translateNode)))
      .observe(document.body,{childList:true,subtree:true});
  }
  toggle.addEventListener('click',()=>{
    saveLanguage(language === 'zh' ? 'en' : 'zh');
    location.reload();
  });
}
