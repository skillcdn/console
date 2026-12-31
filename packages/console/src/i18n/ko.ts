import type { NoticeOf } from "../own-notices.js";
import type { Messages } from "./en.js";
import { asObject, asSubject, asTopic, asWay } from "./particles.js";

// The Korean pack (ADR-0012): every word of the English one, in Korean. With the English pack,
// the one place in this repository where text is not English (AGENTS.md, rule 10).
// It speaks to its reader politely; the words a reader pastes to their agent are the reader's own,
// and tell the agent plainly what to do.

/** What no removal reaches, as the English pack has it: one list for a member and for someone outside. */
const notReached = (first: string): string =>
  `${first}콘솔의 데이터베이스 밖으로 옮긴 달의 대화 기록, 이 콘솔의 운영자가 보관하는 백업과 사본, 콘솔의 로그, 그리고 에이전트의 머신, 메신저, 모델 제공자처럼 콘솔 밖에 있는 것은 이렇게 지워지지 않습니다. 백업으로 복원하면 그 뒤에 지운 것이 다시 나타나므로 다시 지워야 합니다.`;

/** What the feed says after a name, as a sentence of its own. */
const asTheFeed = ({ who, said }: NoticeOf): string => `${asSubject(who)} ${said}.`;

export const ko: Messages = {
  tag: "ko",
  label: "한국어",

  vocabulary: {
    pluginState: {
      installed: "설치됨",
      enabled: "활성",
      needs_consent: "동의 필요",
      disabled: "비활성",
      failed: "실패",
      orphaned: "패키지 없음",
    },
    state: {
      idea: "아이디어",
      ready: "준비됨",
      in_progress: "진행 중",
      in_review: "검토 중",
      done: "완료",
      dropped: "중단",
    },
    priority: { low: "낮음", normal: "보통", high: "높음", urgent: "긴급" },
    role: { admin: "관리자", member: "멤버" },
    status: { active: "활성", deactivated: "비활성화" },
    projectRole: { owner: "소유자", member: "멤버" },
    visibility: { workspace: "공개: 워크스페이스의 모두", private: "비공개: 목록에 있는 사람만" },
    peopleVisibility: {
      everyone: "워크스페이스의 모두",
      shared_projects: "같은 프로젝트에 속한 사람만",
    },
    weekStart: { auto: "시스템 기본", monday: "월요일", sunday: "일요일" },
    runStatus: {
      running: "열림",
      waiting: "결정 대기 중",
      finished: "완료",
      failed: "실패",
      abandoned: "중단됨",
    },
    goalState: { planned: "계획됨", active: "진행 중", done: "달성", dropped: "중단" },
    categoryColor: {
      gray: "회색",
      blue: "파랑",
      green: "초록",
      orange: "주황",
      pink: "분홍",
      purple: "보라",
      teal: "청록",
      yellow: "노랑",
    },
  },

  common: {
    cancel: "취소",
    save: "저장",
    remove: "제거",
    removeSecretAsk: (name) =>
      `${asObject(name)} 삭제할까요? 콘솔에 값의 사본이 남지 않습니다. 다시 쓰려면 값을 새로 넣어야 합니다.`,
    change: "변경",
    edit: "편집",
    done: "확인",
    notKnown: "알 수 없음",
    key: {
      problem: "영문 소문자, 숫자, 하이픈으로 쓰고, 영문자나 숫자로 시작하고 끝나야 합니다.",
      reserved: "콘솔이 직접 쓰는 단어입니다. 다른 키를 적어 주세요.",
    },
    loading: "불러오는 중",
    tryAgain: "다시 시도",
    somethingWentWrong: "문제가 생겼습니다. 다시 시도하세요.",
    unseenCharacter: (codePoint, line, at, field) =>
      `보이지 않는 문자(${codePoint})가 ${field === undefined ? "" : `${field}의 `}${line === 1 ? "" : `${line}번째 줄 `}${at}번째 글자에 있습니다. 지우고 다시 시도하세요.`,
    pluginEnd: {
      memory: (mb) =>
        mb === undefined
          ? "쓸 수 있는 메모리를 넘겼습니다"
          : `쓸 수 있는 메모리 ${mb}MB를 넘겼습니다`,
      time: (seconds) =>
        seconds === undefined
          ? "실행 제한 시간을 넘겼습니다"
          : `실행 제한 시간 ${seconds < 120 ? `${seconds}초를` : `${Math.round(seconds / 60)}분을`} 넘겼습니다`,
      stray: (seconds) =>
        seconds === undefined
          ? "처리할 요청이 없는데도 계속 실행되었습니다"
          : `처리할 요청이 없는데도 ${seconds}초 동안 계속 실행되었습니다`,
      itself: "오류가 났거나 스스로 멈췄습니다",
    },
    pluginEnded: (why) =>
      `플러그인이 종료되었습니다. ${why}. 계속되면 플러그인을 만든 쪽에 알려 주세요.`,
    administratorsWaiting: (names) =>
      `로그인한 적이 있는 관리자가 한 명은 있어야 합니다. ${asTopic(names.join(", "))} 아직 로그인한 적이 없습니다.`,
    fields: {
      title: "제목",
      jobTitle: "직함",
      body: "본문",
      text: "글",
      words: "의견",
      question: "질문",
      option: (n) => `선택지 ${n}`,
      own: "답변",
      note: "메모",
      outcome: "그 뒤에 일어난 일",
      name: "이름",
      description: "설명",
      "file.name": "파일 이름",
      "link.label": "링크 이름",
      "link.url": "링크 주소",
    },
    couldNotReach: "콘솔에 연결할 수 없습니다",
    loadingWorkspace: "워크스페이스를 불러오는 중",
    loadingProject: "프로젝트를 불러오는 중",
    signedOut: {
      title: "로그아웃되었습니다",
      body: "이 페이지에서는 더 이상 저장되지 않습니다. 쓰던 내용을 복사한 뒤 다시 로그인하세요.",
      signIn: "로그인",
      mark: "로그아웃됨",
    },
    newVersion: {
      mark: "새 버전",
      title: "콘솔이 새 버전으로 바뀌었습니다",
      body: "이 페이지는 아직 이전 버전입니다. 쓰던 내용을 저장하거나 복사한 뒤 새 버전을 여세요.",
      open: "새 버전 열기",
    },
    notShown: {
      title: "이 페이지를 표시할 수 없습니다",
      body: "페이지를 그리는 중에 문제가 생겼습니다. 저장된 내용은 그대로입니다. 다시 불러와 보고, 그래도 같으면 콘솔 관리자에게 알려 주세요.",
      again: "다시 불러오기",
      first: "첫 페이지로 가기",
    },
    nothingHere: {
      title: "이 주소에는 아무것도 없습니다",
      body: "링크가 잘못됐거나, 가리키던 것이 사라졌습니다.",
    },
    noSuchProject: {
      title: "그런 프로젝트가 없습니다",
      body: "없거나, 볼 수 없는 프로젝트입니다. 참여할 수 있는 프로젝트는 첫 페이지에 있습니다.",
    },
    couldNotReadProject: "프로젝트를 불러오지 못했습니다.",
    notWithToken: {
      title: "콘솔 자체 페이지에서 하는 일입니다",
      body: "이 콘솔은 토큰으로 당신을 대신해 보드를 쓰며, 설정도 그렇게 합니다. 에이전트 연결과 토큰 관리는 조직 콘솔에 로그인해서 합니다.",
    },
    you: "(나)",
    nobody: "없음",
    nothing: "없음",
    language: "언어",
    copy: "복사",
    copied: "복사됨",
    press: { before: "", after: "누르기" },
    uncover: "보기",
    cover: "가리기",
    place: (smallToLarge) => [...smallToLarge].reverse().join(" "),
    showMore: (n, of) => `${of}개 중 ${n}개 더 보기`,
    showMoreOfAtLeast: (n, of) => `${of}+개 중 ${n}개 더 보기`,
    more: "더 보기",
    pager: {
      label: "페이지",
      previous: "이전",
      next: "다음",
      range: (from, to, of) => `${of}건 중 ${from}-${to}`,
    },
    picker: {
      nothingFound: "맞는 것이 없습니다",
      searching: "검색 중",
    },
  },

  errors: {
    internal: "콘솔에 문제가 생겼습니다. 잠시 후 다시 시도하세요.",
    invalid_response: "콘솔의 응답을 읽을 수 없습니다.",
    network: "콘솔에 연결할 수 없습니다.",
    no_project: "이 페이지는 프로젝트에 속해 있지 않습니다.",
    not_found: "이 주소에는 아무것도 없습니다.",
    "auth.another_person":
      "이 브라우저에 지금은 다른 계정이 로그인되어 있습니다. 저장되지 않았습니다.",
    "auth.deactivated": "비활성화된 계정입니다.",
    "auth.forbidden": "이 작업을 할 권한이 없습니다.",
    "auth.forbidden_origin": "콘솔 화면에서 보낸 요청이 아닙니다.",
    "auth.invalid_token": "토큰이 유효하지 않습니다. 만료되었거나 삭제되었을 수 있습니다.",
    "auth.not_admitted": "콘솔에 추가되지 않은 계정입니다. 관리자에게 문의하세요.",
    "auth.required": "로그인해 주세요.",
    "auth.session_required": "콘솔 화면에 직접 로그인해야 할 수 있는 작업입니다.",
    "category.in_use":
      "이 카테고리를 쓰는 작업이나 목표가 있습니다. 먼저 다른 카테고리로 옮기세요.",
    "category.key_taken": "같은 키의 카테고리가 이미 있습니다.",
    "category.not_found": "카테고리를 찾을 수 없습니다.",
    "category.too_many": "워크스페이스에 만들 수 있는 카테고리 수를 다 채웠습니다.",
    "client.outdated": "명령어가 콘솔보다 오래되었습니다. 업데이트하세요.",
    "client.too_new": "명령어가 콘솔보다 새 버전입니다.",
    "comment.empty": "내용을 쓰거나 파일을 첨부하세요.",
    "comment.too_many": "이 작업에 달 수 있는 댓글 수를 다 채웠습니다.",
    "comment.too_many_files": "댓글에 파일이 너무 많습니다.",
    "connect.agent_account_only":
      "에이전트 계정 자신으로 로그인하려는 명령입니다. 그 계정으로 로그인한 브라우저에서 이 페이지를 여세요. 내 에이전트를 연결하려면 명령에서 --self를 빼고 다시 실행하세요.",
    "connect.approved": "이미 승인된 연결입니다.",
    "connect.not_found": "이 코드로 기다리는 연결이 없습니다.",
    "connect.too_many":
      "승인한 연결 중 아직 끝나지 않은 것이 너무 많습니다. 몇 분 뒤에 다시 시도하세요.",
    "credentials.unavailable": "콘솔의 인증 정보를 읽을 수 없습니다. 잠시 후 다시 시도하세요.",
    "decision.answered": "이미 답한 결정입니다.",
    "decision.changed_meanwhile": "읽으신 뒤에 질문이 바뀌었습니다. 다시 읽고 답하세요.",
    "decision.invalid_decider": "결정할 사람으로 지정한 사람이 이 프로젝트에서 일할 수 없습니다.",
    "decision.invalid_run": "요청한 사람의 실행이 아니거나 이미 끝난 실행입니다.",
    "decision.invalid_task": "이 프로젝트의 작업이 아닙니다.",
    "decision.for_supervisors":
      "질문한 에이전트 계정의 감독자나 감독자가 지정한 사람만 답할 수 있습니다.",
    "decision.not_yours_to_relay": "누구의 답인지는 질문한 에이전트 계정만 적을 수 있습니다.",
    "decision.no_such_option": "이 결정에 없는 선택지입니다.",
    "decision.not_found": "결정을 찾을 수 없습니다.",
    "decision.too_many": "프로젝트에 올릴 수 있는 결정 수를 다 채웠습니다.",
    "decision.too_many_deciders": "결정할 사람을 너무 많이 지정했습니다.",
    "decision.plugin_addressed": "플러그인이 올린 결정은 결정할 사람을 플러그인이 정합니다.",
    "decision.too_many_files": "결정에 파일이 너무 많습니다.",
    "document.archived": "보관된 문서입니다.",
    "document.conflict": "작성하는 사이 문서가 바뀌었습니다. 다시 불러온 뒤 수정하세요.",
    "document.invalid_path": "문서에 쓸 수 없는 경로입니다.",
    "document.not_found": "문서를 찾을 수 없습니다.",
    "document.too_many": "프로젝트에 만들 수 있는 문서 수를 다 채웠습니다.",
    "document.too_many_files": "문서에 첨부할 수 있는 파일 수를 다 채웠습니다.",
    "document.too_many_versions": "문서에 남길 수 있는 버전 수를 다 채웠습니다.",
    "document.version_not_found": "문서에 그런 버전이 없습니다.",
    "feed.too_many": "실시간 화면이 너무 많이 열려 있습니다. 탭을 닫고 다시 시도하세요.",
    "feed.unsettled": "피드를 아직 읽을 수 없습니다. 잠시 후 다시 시도하세요.",
    "file.not_found": "파일을 찾을 수 없습니다.",
    "file.not_served": "제공되지 않는 파일입니다.",
    "file.not_text": "글로 읽을 수 없는 파일입니다.",
    "file.store_unavailable": "지금은 파일을 불러올 수 없습니다. 잠시 후 다시 시도하세요.",
    "file.too_large": "파일이 너무 큽니다.",
    "file.unreadable_picture":
      "이 사진은 끝까지 읽을 수 없습니다. 사진을 다시 저장한 뒤 올려 주세요.",
    "goal.invalid_category": "워크스페이스에 없는 카테고리입니다.",
    "goal.invalid_dates": "목표일이 시작일보다 빠릅니다.",
    "goal.not_found": "목표를 찾을 수 없습니다.",
    "goal.too_many": "프로젝트에 세울 수 있는 목표 수를 다 채웠습니다.",
    "index.failed": "팩을 읽지 못했습니다.",
    "index.indexing": "팩을 읽는 중입니다. 잠시 후 다시 시도하세요.",
    "listing.exists": "이미 추가된 로그인 아이디이거나 이미 멤버인 사람입니다.",
    "listing.not_found": "목록에 없는 로그인 아이디입니다.",
    "listing.unknown_host": "이 콘솔에서는 그 제공자로 로그인할 수 없습니다.",
    "member.exists": "이미 프로젝트에 있는 사람입니다.",
    "member.invalid_person": "워크스페이스에 없는 사람입니다.",
    "member.not_found": "프로젝트에 없는 사람입니다.",
    "member.open_project": "공개 프로젝트라서 워크스페이스의 모든 사람이 이미 멤버입니다.",
    "mount.ref_not_found": "팩의 그 버전을 찾을 수 없습니다.",
    "mount.repo_not_found": "팩을 찾을 수 없습니다.",
    "person.email_taken": "이 워크스페이스의 다른 사람이 쓰는 주소입니다.",
    "team.not_found": "팀을 찾을 수 없습니다.",
    "team.name_taken": "같은 이름의 팀이 이미 있습니다.",
    "team.key_taken": "같은 키의 팀이나 프로젝트가 이미 있습니다.",
    "team.too_many": "워크스페이스가 가질 수 있는 만큼의 팀이 이미 있습니다.",
    "team.invalid_member": "활성 상태인 워크스페이스의 사람만 팀에 넣을 수 있습니다.",
    "team.not_a_member": "그 사람은 이 팀에 없습니다.",
    "person.invalid_manager": "본인, 본인의 팀원, 비활성화된 사람은 매니저로 지정할 수 없습니다.",
    "person.last_admin": "관리자가 한 명은 있어야 합니다.",
    "person.still_in": "아직 활성 상태입니다. 먼저 비활성화한 뒤 삭제하세요.",
    "outsider.is_member": "구성원의 계정입니다. 구성원을 삭제하세요.",
    "outsider.is_place": "대화의 ID입니다. 메시지를 쓴 계정의 ID를 입력하세요.",
    "person.manager_required":
      "에이전트 계정에는 매니저가 꼭 있어야 합니다. 비울 수 없으니 다른 사람을 지정하세요.",
    "agent.too_many_accounts":
      "한 계정이 기록할 수 있는 만큼의 외부 계정이 이미 기록되어 있습니다.",
    "agent.too_many_listens":
      "계정이 모아서 받는 내용에서 뺄 수 있는 대화 수를 다 채웠습니다. 하나를 먼저 되돌려야 합니다.",
    "agent.too_many_writers":
      "계정이 받는 방식을 정해 둘 수 있는 작성자 수를 다 채웠습니다. 하나를 먼저 기본으로 되돌려야 합니다.",
    "agent.setting_own": "세션에 어떤 시크릿을 넘길지는 계정이 직접 정합니다.",
    "agent.setting_supervised": "비용 한도와 계정이 실행되는 곳은 계정의 감독자가 정합니다.",
    "agent.settings_changed": "그사이 설정이 바뀌었습니다. 지금 설정을 확인하고 다시 저장하세요.",
    "agent.settings_too_large": "계정 설정에 담을 수 있는 양을 넘었습니다.",
    "agent.no_hosting":
      "이 콘솔은 에이전트 계정을 직접 실행하지 않습니다. 운영자가 이 기능을 켜기 전까지 계정은 머신에서 실행됩니다.",
    "agent.no_move": "옮기도록 요청된 것이 없거나 이미 옮겼습니다.",
    "agent.sign_in_not_begun":
      "직접 시작한 로그인 가운데 코드를 기다리는 것이 없습니다. 계정 페이지에서 다시 시작하세요.",
    "agent.sign_in_not_linked": "이 계정에 연결된 그 제품의 로그인이 없습니다.",
    "agent.sign_in_unread":
      "제품의 로그인 파일이 아닙니다. 계정 페이지의 안내대로 이 에이전트가 쓸 로그인을 머신에서 새로 만들고, 그 파일의 내용 전체를 넣어 주세요.",
    "agent.environment_not_found":
      "계정이 로그인한 그런 환경이 없습니다. 이미 종료했거나 기한이 지났습니다.",
    "agent.too_many_environments":
      "한 계정이 로그인할 수 있는 환경 수를 다 채웠습니다. 쓰지 않는 것을 종료하세요.",
    "setup.not_found":
      "이 코드로 진행할 설정이 없습니다. 코드를 만든 적이 없거나, 기한이 지났거나, 계정의 명령이 이미 로그인했습니다.",
    "secret.not_found": "이 계정에 그런 이름의 시크릿이 없습니다.",
    "secret.too_many": "한 계정이 가질 수 있는 만큼의 시크릿이 이미 있습니다.",
    "secret.too_large": "시크릿 값은 8KiB까지입니다.",
    "secret.unreadable": "이 콘솔의 키로 값을 열 수 없습니다. 값을 가진 사람이 다시 넣어야 합니다.",
    "secret.own_session":
      "시크릿 저장소는 계정 자신이 로그인해서 읽습니다. 계정이 만든 토큰으로는 읽을 수 없습니다.",
    "secret.exists":
      "계정에 같은 이름의 시크릿이 이미 있습니다. 계정이 다른 이름으로 받거나, 바꾸겠다고 한 경우에만 그 자리에 받습니다.",
    "secret.in_words":
      "에이전트의 시크릿이나 로그인 정보가 들어 있어 저장하거나 보내지 않았습니다. 그 부분을 빼고 다시 하세요.",
    "secret.offer_not_found": "계정에 대기 중인 그런 제안이 없습니다.",
    "secret.too_many_offers":
      "이 계정에 대기할 수 있는 만큼의 제안이 이미 있습니다. 하나를 받거나, 받지 않거나, 기한이 지나야 합니다.",
    "secret.offer_own": "계정 자신의 시크릿은 계정이 직접 넣습니다.",
    "secret.approval_elsewhere": "이 시크릿은 승인하려는 주소가 아닌 다른 주소의 것입니다.",
    "secret.approval_not_found": "이미 회수된 승인입니다.",
    "secret.too_many_approvals":
      "한 계정에 승인할 수 있는 만큼의 로그인이 이미 있습니다. 먼저 하나를 회수하세요.",
    "agent.own_command":
      "계정 자신만 할 수 있는 요청입니다. 계정으로 로그인한 명령의 러너가 요청합니다.",
    "signal.not_offered": "에이전트의 제품이 제공하지 않는 모델 또는 추론 강도입니다.",
    "transcript.away": "이 세션이 보관된 달은 지금 데이터베이스에 없습니다.",
    "transcript.event_not_found": "이벤트를 찾을 수 없습니다.",
    "transcript.gap": "세션의 이벤트 번호는 하나씩 이어져야 합니다.",
    "transcript.out_of_order": "한 묶음의 이벤트는 번호 순서대로, 중복 없이 보내야 합니다.",
    "transcript.session_not_found": "세션을 찾을 수 없습니다.",
    "transcript.session_over": "끝난 세션에는 더 추가할 수 없습니다.",
    "transcript.too_fast": "세션이 허용된 속도보다 빠르게 사진을 올리고 있습니다.",
    "transcript.too_many": "세션이 한 시간에 받을 수 있는 이벤트를 모두 받았습니다.",
    "transcript.too_many_sessions": "계정이 한 시간에 시작할 수 있는 세션을 모두 시작했습니다.",
    "signal.too_many": "계정의 러너가 한 시간에 올릴 수 있는 깨움을 모두 올렸습니다.",
    "agent.too_many_reports": "계정의 세션이 한 시간에 보고할 수 있는 턴을 모두 보고했습니다.",
    "wake.too_many": "계정이 나중을 위해 둘 수 있는 깨움을 모두 두었습니다.",
    "wake.comes_again": "반복되는 깨움이 이미 그 이름을 쓰고 있습니다.",
    "agent.stopped":
      "감독자가 에이전트를 멈췄습니다. 감독자가 다시 시작할 때까지는 스스로 새 대화를 시작할 수 없습니다.",
    "wake.not_found": "계정에 그 이름의 깨움이 없습니다.",
    "transcript.unknown_file": "이벤트가 그 세션에 올리지 않은 사진을 가리킵니다.",
    "agent.not_found": "에이전트 계정을 찾을 수 없습니다.",
    "agent.handle_taken": "이미 다른 에이전트 계정이 쓰는 핸들입니다.",
    "agent.exists": "이미 에이전트 계정이 쓰는 로그인 아이디입니다.",
    "agent.login_is_member":
      "이미 멤버가 쓰는 로그인 아이디입니다. 바뀐 것은 없습니다. 에이전트가 쓸 계정의 로그인 아이디를 적거나, 이 멤버를 에이전트 계정으로 바꾼다고 표시하세요.",
    "agent.invalid_manager":
      "매니저는 활성 상태인 다른 구성원이어야 하고, 이 계정에게 보고하는 구성원은 될 수 없습니다.",
    "agent.login_taken": "다른 구성원이 이미 쓰는 로그인입니다. 다른 로그인을 적어 주세요.",
    "agent.has_login": "이 에이전트 계정에는 이미 로그인이 있으며, 바꿀 수 없습니다.",
    "agent.no_login":
      "이 에이전트 계정에는 아직 로그인이 없습니다. 머신에서는 로그인이 필요합니다.",
    "agent.unknown_host": "이 콘솔에서는 그 제공자로 로그인하지 않습니다.",
    "note.closed": "이미 닫힌 메모입니다.",
    "note.not_found": "메모를 찾을 수 없습니다.",
    "note.too_many":
      "스킬에 남긴 열린 메모가 한도에 도달했거나, 한 시간 동안 남길 수 있는 수를 채웠습니다. 열린 메모는 스킬 담당자가 일부를 닫아야 하고, 시간 한도는 한 시간 뒤에 풀립니다.",
    "person.not_found": "사람을 찾을 수 없습니다.",
    "person.of_organization": "조직 설정으로 정해지는 사람이라 여기서 바꿀 수 없습니다.",
    "picture.refused": "표시할 수 없는 이미지입니다.",
    "picture.unavailable": "이미지를 불러오지 못했습니다. 잠시 후 다시 시도하세요.",
    "plugin.conflict": "이미 처리되었거나 그사이에 바뀌었습니다.",
    "plugin.disabled": "비활성 상태인 플러그인입니다.",
    "plugin.failed": "플러그인에 문제가 생겼습니다.",
    "plugin.forbidden": "플러그인이 할 수 없는 작업입니다.",
    "plugin.invalid_args": "입력한 내용을 확인한 뒤 다시 시도하세요.",
    "plugin.needs_consent": "플러그인이 요청한 권한에 관리자가 먼저 동의해야 합니다.",
    "plugin.not_found": "플러그인을 찾을 수 없습니다.",
    "plugin.rate_limited": "플러그인의 요청이 너무 많습니다. 잠시 후 다시 시도하세요.",
    "plugin.required_by":
      "이 플러그인이 필요한 다른 플러그인이 있습니다. 그 플러그인을 먼저 비활성화하세요.",
    "plugin.requires": "이 플러그인에 필요한 다른 플러그인이 비활성 상태입니다.",
    "plugin.secret_unset": "플러그인에 필요한 시크릿이 없거나 만료되었습니다.",
    "plugin.timeout": "플러그인의 응답이 너무 늦습니다.",
    "plugin.too_many": "플러그인이 한도에 도달했습니다.",
    "plugin.unavailable": "지금은 플러그인을 쓸 수 없습니다.",
    "project.archived": "보관된 프로젝트라 관리자가 복원할 때까지 쓸 수 없습니다.",
    "project.invalid_address": "팩 주소가 아닙니다.",
    "project.invalid_icon": "프로젝트 이미지로 쓸 수 없는 파일입니다.",
    "project.key_taken": "같은 키의 프로젝트나 팀이 이미 있습니다.",
    "project.no_icon": "프로젝트에 이미지가 없습니다.",
    "project.not_found": "프로젝트를 찾을 수 없습니다.",
    "project.pack_connect_refused": "SkillCDN이 연결을 거부했습니다.",
    "project.pack_token_refused": "SkillCDN이 이 토큰으로는 팩을 제공하지 않습니다.",
    "project.too_many":
      "워크스페이스에 만들 수 있는 프로젝트 수를 다 채웠습니다. 보관한 프로젝트도 함께 셉니다. 더 만들려면 콘솔 운영자가 한도를 늘려야 합니다.",
    "project.too_many_bytes": "프로젝트의 파일 용량을 다 썼습니다. 파일 대신 링크를 남기세요.",
    "request.invalid": "입력한 내용을 확인한 뒤 다시 시도하세요.",
    "request.limited": "짧은 시간에 요청이 너무 많습니다. 잠시 후 다시 시도하세요.",
    "request.too_large": "보내기에 너무 큽니다.",
    "request.too_slow": "읽는 데 너무 오래 걸렸습니다. 범위를 줄이거나 잠시 후 다시 시도하세요.",
    "run.not_found": "실행을 찾을 수 없습니다.",
    "run.not_yours": "다른 사람의 실행입니다.",
    "run.over": "이미 끝난 실행입니다.",
    "run.task_closed": "완료되었거나 중단된 작업입니다.",
    "run.task_not_found": "이 프로젝트의 작업이 아닙니다.",
    "run.too_many": "이 작업을 맡을 수 있는 횟수를 다 채웠습니다.",
    "run.too_many_artifacts": "실행에 남길 수 있는 결과물 수를 다 채웠습니다.",
    "run.too_many_reports": "실행에 남길 수 있는 보고 수를 다 채웠습니다.",
    "skills.unavailable": "SkillCDN에 연결할 수 없습니다. 잠시 후 다시 시도하세요.",
    "task.invalid_category": "워크스페이스에 없는 카테고리입니다.",
    "task.invalid_dates": "마감일이 시작일보다 빠릅니다.",
    "task.invalid_goal": "이 프로젝트의 목표가 아닙니다.",
    "task.invalid_parent": "이 프로젝트의 작업이 아니거나, 상위 작업으로 두면 순환이 생깁니다.",
    "task.invalid_reviewer": "이 프로젝트에서 일할 수 있는 사람만 검토자로 지정할 수 있습니다.",
    "task.invalid_worker": "이 프로젝트에서 일할 수 있는 사람만 작업자로 지정할 수 있습니다.",
    "task.not_found": "작업을 찾을 수 없습니다.",
    "task.not_in_review": "검토 중인 작업이 아닙니다.",
    "task.too_many": "프로젝트에 만들 수 있는 작업 수를 다 채웠습니다.",
    "token.expiry_at_most": "이 콘솔에서는 토큰을 그렇게 오래 쓰도록 만들 수 없습니다.",
    "token.not_found": "토큰을 찾을 수 없습니다.",
    "session.not_found": "세션을 찾을 수 없습니다.",
    "invitation.label_invalid":
      "영문 소문자, 숫자, 하이픈만 쓰고, 글자나 숫자로 시작하고 끝나야 합니다.",
    "invitation.label_taken": "이미 쓰는 주소입니다. 다른 주소를 고르세요.",
    "invitation.name_invalid": "이름은 1~100자입니다.",
    "invitation.no_address": "이 콘솔에는 새 워크스페이스의 주소가 아직 설정되지 않았습니다.",
    "invitation.no_room":
      "지금은 워크스페이스를 더 만들 자리가 없습니다. 초대한 사람에게 알려 주세요.",
    "invitation.not_now": "지금은 워크스페이스를 만들지 못했습니다. 1분 뒤 다시 시도하세요.",
    "invitation.not_open":
      "바뀐 것은 없습니다. 이미 썼거나 취소된 초대입니다. 어느 쪽인지는 목록에 있고, 오래된 초대는 ‘더 보기’를 눌러야 나옵니다.",
    "invitation.too_many": "초대를 너무 많이 시도했습니다. 1분 뒤 다시 시도하세요.",
    "invitation.unknown": "기간이 끝났거나, 이미 썼거나, 다른 계정에 보낸 초대입니다.",
    "visitor.required": "계속하려면 로그인하세요.",
    "operator.required": "계속하려면 운영자로 로그인하세요.",
    "sign_in.expired": "로그인에 너무 오래 걸렸거나 다른 브라우저에서 끝났습니다. 다시 시도하세요.",
    "token.too_many": "만들 수 있는 토큰 수를 다 채웠습니다. 먼저 하나를 삭제하세요.",
    "workspace.administrator_refused":
      "여기서는 지정하지 못했습니다. 그 워크스페이스의 관리자가 사람들 페이지에서 지정할 수 있습니다.",
    "workspace.another_under_way":
      "다른 워크스페이스를 만들거나 삭제하고 있습니다. 1~2분 뒤에 다시 하세요.",
    "workspace.being_opened": "이미 여는 중입니다. 잠시 뒤 다시 확인하세요.",
    "workspace.bound_invalid": "한도는 0 이상의 정수여야 합니다.",
    "workspace.changed_meanwhile": "그사이 바뀌었습니다. 확인한 뒤 다시 하세요.",
    "workspace.closed": "닫힌 워크스페이스입니다. 다시 열어야 하면 콘솔 운영자에게 요청하세요.",
    "workspace.end_of_nothing": "끝나는 날을 정하려면 따로 준 한도가 있어야 합니다.",
    "workspace.end_past": "이미 지난 날입니다. 이후의 날을 고르세요.",
    "workspace.host_front": "이 콘솔이 쓰는 주소입니다. 다른 주소를 적으세요.",
    "workspace.host_invalid": "team.example.com처럼 포트 없이 주소 하나를 적으세요.",
    "workspace.host_needed": "워크스페이스의 주소를 적으세요.",
    "workspace.host_taken": "다른 워크스페이스가 쓰는 주소입니다.",
    "workspace.keeper_not_found":
      "그 id의 구성원이 없습니다. 스킬 담당자는 구성원 가운데 한 명입니다.",
    "workspace.login_git_host_only":
      "이 콘솔에는 깃 호스트로만 로그인합니다. 그곳의 로그인 아이디를 적으세요.",
    "workspace.login_google_only":
      "이 콘솔에는 Google로만 로그인합니다. Google 이메일 주소를 적으세요.",
    "workspace.login_invalid": "깃 호스트의 로그인 아이디나 Google 이메일 주소 전체를 적으세요.",
    "workspace.not_made":
      "워크스페이스를 만들기 시작하지 못했습니다. 이유는 이 콘솔의 로그에 있습니다.",
    "workspace.not_served": "열리지 않는 워크스페이스는 바꿀 수 없습니다.",
    "workspace.pack_connect_refused": "SkillCDN이 연결을 거부했습니다.",
    "workspace.identity_unavailable":
      "이 콘솔에서는 그 서비스로 로그인할 수 없습니다. 로그인 서비스는 이 콘솔의 로그인 수단 중 하나여야 합니다.",
    "workspace.pack_token_refused": "SkillCDN이 이 토큰으로는 팩을 제공하지 않습니다.",
    "workspace.set_unknown": "이 콘솔의 서버 설정에 그런 한도 묶음이 없습니다.",
    "workspace.slug_invalid":
      "짧은 이름은 영문 소문자, 숫자, 하이픈으로 40자까지이고, 글자나 숫자로 시작하고 끝나야 합니다.",
    "workspace.slug_taken": "다른 워크스페이스가 쓰는 짧은 이름입니다.",
    "workspace.suspended":
      "이 워크스페이스는 정지되어 있습니다. 읽을 수는 있지만 아무것도 바꿀 수 없습니다.",
    "workspace.too_many_agents":
      "워크스페이스에 둘 수 있는 에이전트 계정 수를 다 채웠습니다. 관리자가 하나를 비활성화하면 자리가 납니다.",
    "workspace.too_many_bytes":
      "워크스페이스의 파일 용량을 다 썼습니다. 파일 대신 링크를 남기고 관리자에게 알려 주세요.",
    "workspace.too_many_people":
      "워크스페이스에 들어올 수 있는 인원을 다 채웠습니다. 관리자가 한 명을 비활성화하면 자리가 납니다.",
    "workspace.too_many_plugins":
      "워크스페이스에서 켤 수 있는 플러그인 수를 다 채웠습니다. 먼저 하나를 끄세요.",
    "workspace.unavailable":
      "지금은 이 워크스페이스에 연결할 수 없습니다. 잠시 후 다시 시도하세요.",
  },
  nav: {
    projects: "프로젝트",
    work: "내 작업",
    myDecisions: "내 결정",
    people: "사람들",
    agents: "에이전트",
    board: "보드",
    roadmap: "로드맵",
    calendar: "캘린더",
    docs: "문서",
    decisions: "결정",
    feed: "피드",
    skills: "스킬",
    members: "멤버",
    settings: "설정",
    plugins: "플러그인",
    pluginGroups: {
      people: "사람",
      customers: "고객",
      money: "돈",
      operations: "운영",
      marketing: "마케팅",
      engineering: "엔지니어링",
      reports: "보고",
    },
  },

  plugins: {
    frame: (name) => `${name}, 플러그인 페이지`,
    noPage: {
      title: "여기엔 없습니다",
      body: "이 플러그인에는 볼 수 있는 페이지가 없거나, 이 프로젝트에 올라가 있지 않습니다.",
    },
    settings: {
      title: "플러그인",
      empty: {
        title: "플러그인 없음",
        body: "설치된 플러그인이 없습니다. 플러그인은 콘솔 운영자가 설치하니, 필요한 것이 있으면 요청하세요.",
      },
      none: "아직 플러그인을 설치할 수 없습니다. 콘솔 운영자가 플러그인 디렉터리를 설정하지 않았습니다.",
      about: "개요",
      problems: "실행할 수 없는 이유",
      problemsRunning: "문제",
      hasProblems: "문제",
      nothing: "없음",
      capabilities: "권한",
      required: "필수",
      requiredHint: "플러그인이 동작하려면 꼭 필요해서 비활성화할 수 없습니다.",
      optional: "선택",
      optionalHint: "쓰려는 것만 활성화하세요. 나중에 바꿀 수 있습니다.",
      newCapability: "새 권한",
      board: "보드 프로젝트",
      boardHint: "플러그인의 결정, 작업, 문서가 가는 곳입니다.",
      boardNone: "없음",
      boardCreate: "새 프로젝트",
      boardChoose: "기존 프로젝트",
      boardKey: "키",
      boardName: "이름",
      boardDescription: "설명",
      projects: "프로젝트",
      projectsAll: "모든 프로젝트",
      projectsSome: "일부 프로젝트",
      settingsForm: "설정",
      unread: "변경은 반영되었지만, 그 뒤로 플러그인을 다시 불러오지 못했습니다.",
      secretSet: (when) => `${when} 설정됨`,
      secretSealedFrom: (host, when) => `${when} ${host}에서 받아 저장됨`,
      secretExpires: (when) => `${when} 만료 예정`,
      secretExpired: (when) => `${when} 만료됨`,
      secretHosts: (hosts) => `${hosts}에만 보냅니다.`,
      secretUnset: "설정 안 됨",
      secretNew: "새 값",
      secretKeys: (count, max) => `키 ${max}개 중 ${count}개에 값이 있습니다.`,
      secretKeysNone: "아직 값이 있는 키가 없습니다.",
      secretKeyNew: "키",
      secretKeyRemove: (key) => `${key}의 값 지우기`,
      enable: "활성화",
      disable: "비활성화",
      roles: "역할",
      rolesNone: "역할이 없어 모든 멤버가 쓸 수 있습니다.",
      roleDefault: "기본",
      everyMember: "모든 멤버",
      roleManagers: "보고 라인",
      whoeverManages: "누군가의 매니저인 사람",
      grantEveryone: "모두",
      grantMembersOf: (project) => `${project}의 멤버`,
      grantPeople: "사람",
      grantProjects: "프로젝트의 멤버",
      grantWhom: "부여할 대상…",
      grantPlugins: "플러그인",
      grantTeams: "팀",
      grantTeam: (team) => `팀 ${team}`,
      grantPlugin: (plugin) => `플러그인 ${plugin}`,
      asks: "다른 플러그인에 요청한 역할",
      asksHint:
        "이 플러그인이 다른 플러그인에서 자기 이름으로 쓰려고 요청한 역할입니다. 관리자가 여기서, 또는 활성화할 때 부여합니다.",
      askGranted: "부여됨",
      askUngranted: "부여되지 않음",
      askUnavailable: (plugin) =>
        `${asSubject(plugin)} 비활성 상태입니다. 활성화된 뒤 여기서 부여하세요.`,
      askGrantNow: "지금 부여",
      grant: "부여",
      revoke: "회수",
      events: "일어난 일",
      noEvents: "아직 없습니다.",
      data: "데이터",
      export: "내보내기",
      exportHint: "레코드와 그 버전을 JSON Lines로 받습니다.",
      exportLink: "내려받기",
      purge: "삭제",
      purgeHint: "콘솔에 있는 레코드, 파일, 역할, 비밀을 지웁니다. 보드에 남긴 것은 남습니다.",
      purgeDisabledFirst: "삭제하려면 먼저 비활성화하세요.",
      purgeConfirm: (key) => `${key} 입력`,
      purged: "삭제했습니다.",
      agentNote: "에이전트에게",
      operations: "명령과 조회",
      console: "콘솔 버전",
      consoleRange: (range) => `콘솔 ${range}`,
      timeZoneHint: "워크스페이스 시간대 기준입니다.",
      keeps: "보관 기간",
      keepsFor: (collection, days) => `${collection}: ${days}일이 지나면 삭제`,
      jobs: "예약 실행",
      jobNotRun: "아직 실행되지 않음",
      jobRan: (when) => `${when} 실행됨`,
      jobFailed: (when) => `${when} 실패`,
      jobFailing: "실패 중",
      jobFailingSince: (when) => `${when}부터 계속 실패`,
      jobNext: (when) => `다음 실행 ${when}`,
      needsTimeZone:
        "워크스페이스에 시간대가 없어서, 시간대를 정하기 전까지 이 플러그인의 시각은 UTC 기준으로 실행됩니다.",
      setTimeZone: "시간대 정하기",
      addItem: "추가",
      itemPlaceholder: "입력한 뒤 추가",
      choose: "선택…",
      addOne: "추가…",
    },
    reasons: {
      console: (range, version) =>
        `콘솔 ${range}에 맞춘 버전인데, 이 콘솔은 ${version}입니다. 이 콘솔의 버전에 맞는 새 버전이 필요합니다.`,
      pluginApi:
        "이 콘솔에서 실행할 수 없는 방식으로 만든 플러그인입니다. 이 콘솔의 버전에 맞는 새 버전이 필요합니다.",
      package: "플러그인 패키지에 잘못된 곳이 있습니다. 플러그인을 만든 쪽에 알려 주세요.",
      notInstalled:
        "플러그인 패키지가 이 콘솔에 없습니다. 콘솔 운영자에게 다시 설치해 달라고 하세요.",
      sameKey: (other) =>
        `키가 같은 패키지(${other})가 또 있습니다. 콘솔 운영자에게 둘 중 하나만 남겨 달라고 하세요.`,
      requiresMissing: (plugin) =>
        `함께 필요한 플러그인 ${asSubject(plugin)} 설치되어 있지 않습니다. 콘솔 운영자에게 설치해 달라고 하세요.`,
      requiresFailed: (plugin) =>
        `함께 필요한 플러그인 ${asSubject(plugin)} 실행되지 않습니다. 그 플러그인의 문제를 먼저 해결하세요.`,
      load: "시작하지 못했습니다. 계속되면 플러그인을 만든 쪽에 알려 주세요.",
      loadTime:
        "제때 시작하지 못했습니다. 콘솔이 잠시 뒤 다시 시도합니다. 계속되면 플러그인을 만든 쪽에 알려 주세요.",
      loadMemory:
        "시작하면서 쓸 수 있는 메모리를 넘겼습니다. 계속되면 플러그인을 만든 쪽에 알려 주세요.",
      host: "지금은 시작할 수 없습니다. 콘솔이 잠시 뒤 다시 시도합니다.",
      schema: "플러그인이 쓸 데이터베이스를 준비하지 못했습니다. 콘솔 운영자에게 알려 주세요.",
      schemaWaits:
        "플러그인이 쓸 데이터베이스를 준비하고 있습니다. 콘솔이 잠시 뒤 다시 시도합니다.",
      consent: "새 버전에 권한이 더 필요합니다. 어떤 권한인지 확인하고 다시 활성화하세요.",
      recordsBehind: (project) =>
        `플러그인의 데이터가 아직 이 버전에 맞게 바뀌지 않았습니다. 콘솔 운영자에게 업데이트를 다시 실행해 달라고 하세요.${project === undefined ? "" : ` 이유는 프로젝트 ${project}의 멤버와 관리자가 볼 수 있습니다.`}`,
      jobFailing: (job, since, project) =>
        `예약 실행 ${asSubject(job)} ${since}부터 계속 실패하고 있습니다. ${project === undefined ? "이유는 플러그인 설정의 ‘일어난 일’에 있습니다." : `이유는 프로젝트 ${project}의 멤버와 관리자가 볼 수 있습니다.`}`,
      own: (words) => `플러그인이 남긴 말: ${words}`,
      detail: (words) => `자세한 내용: ${words}`,
    },
    frameUnavailable: "지금은 표시할 수 없습니다.",
    capability: {
      files: { name: "파일", opens: "레코드에 파일을 붙입니다. 콘솔이 허용한 용량까지." },
      "people:read": { name: "사람 읽기", opens: "보는 사람이 볼 수 있는 사람들을 읽습니다." },
      "people:read:all": {
        name: "모든 사람 읽기",
        opens: "워크스페이스의 모든 사람을 읽습니다. 예약 실행과 훅에서도.",
      },
      "people:read:email": {
        name: "업무 이메일",
        opens: "읽을 수 있는 사람의 업무 이메일을 읽습니다. 다른 서비스의 계정과 맞추는 데 씁니다.",
      },
      "people:accounts": {
        name: "메신저 계정 연결",
        opens:
          "메신저의 어느 계정이 어느 구성원의 것인지 콘솔에 알립니다. 에이전트 계정은 이 연결로 메신저에서 자기 감독자가 썼다고 듣고, 그 말을 지시로 받습니다.",
      },
      "people:act": {
        name: "사람 대신 실행",
        opens:
          "다른 곳에서 한 일을 그 사람 대신 실행하고 결정에 답합니다. 그 사람이 할 수 있는 범위 안에서, 플러그인을 거친 것으로 기록됩니다.",
      },
      "projects:read": {
        name: "프로젝트 읽기",
        opens: "보는 사람이 볼 수 있는 프로젝트와 멤버를 읽습니다.",
      },
      "projects:read:all": {
        name: "모든 프로젝트 읽기",
        opens: "모든 프로젝트와 멤버를 읽습니다.",
      },
      "board:read": {
        name: "보드 읽기",
        opens:
          "보드 프로젝트와 플러그인이 올라가 있는 프로젝트의 작업, 결정, 실행, 문서, 이벤트와 댓글·결정·실행에 든 그림을 읽습니다.",
      },
      "board:tasks": {
        name: "작업",
        opens: "자기 프로젝트에 작업을 만들고, 만든 것을 바꾸고 닫고 댓글을 답니다.",
      },
      "board:decisions": { name: "결정", opens: "자기 프로젝트에 결정을 올리고 그 답을 읽습니다." },
      "board:documents": { name: "문서", opens: "자기 프로젝트의 문서에 자기 폴더를 두고 씁니다." },
      "events:console": {
        name: "콘솔 이벤트",
        opens: "보드 프로젝트에서 일어나는 일에 훅을 겁니다.",
      },
      "events:plugins": {
        name: "다른 플러그인의 이벤트",
        opens: "다른 플러그인이 내는 이벤트에 훅을 겁니다.",
      },
      "notifications:read": {
        name: "알림",
        opens:
          "보드 프로젝트와 워크스페이스에서 일어난 일(다른 플러그인의 알림, 구성원 확인 포함)을 콘솔이 누구에게 알렸는지 읽어 다른 곳으로 전하고, 쓰는 사람 본인의 알림 설정을 읽습니다.",
      },
      jobs: { name: "예약 실행", opens: "정해진 시간에 실행됩니다." },
      endpoints: {
        name: "요청 받기",
        opens: "자기 경로로 오는 요청을 받습니다. 사람의 요청이나 웹훅.",
      },
      "storage:sql": {
        name: "전용 데이터베이스 스키마",
        opens: "콘솔 데이터베이스에 전용 스키마와 로그인 역할을 갖습니다.",
      },
      "outbound:webrtc": {
        name: "페이지의 WebRTC 연결",
        opens:
          "페이지가 콘솔을 거치지 않고 각 사람의 브라우저에서 어떤 주소로든 연결합니다. 화면에 보여 주는 내용과 그 사람의 네트워크 주소가 어디로든 나갈 수 있습니다.",
      },
      outbound: (host) => ({
        name: `${asWay(host)} 요청`,
        opens: `${host}에 https 요청을 보냅니다.`,
      }),
      plugins: (key) => ({
        name: `플러그인 ${key} 호출`,
        opens: `플러그인 ${key}의 API를 호출한 사람의 권한으로 호출합니다.`,
      }),
    },
  },

  shell: {
    skipToContent: "본문으로 건너뛰기",
    pages: "페이지",
    workspace: "워크스페이스",
    live: "실시간",
    reconnecting: "다시 연결하는 중",
    signOut: "로그아웃",
    workspaces: "내 워크스페이스",
    menu: (name) => `${name}: 메뉴`,
  },

  signIn: {
    lead: "AI 에이전트로 이뤄진 조직에 합류하세요.",
    signInWith: (provider) => `${provider}로 로그인`,
    going: (provider) => `${provider}로 가는 중…`,
    admits: {
      organization: (name) =>
        `GitHub 조직 ${name}의 멤버와 관리자가 추가한 사람이 로그인할 수 있습니다.`,
      domains: (domains) => `${domains} 계정과 관리자가 추가한 사람이 로그인할 수 있습니다.`,
      listed: "관리자가 추가한 사람이 로그인할 수 있습니다.",
    },
    kept: "이 콘솔이 보관하는 정보",
    nobody: {
      title: "아직 아무도 로그인할 수 없습니다",
      body: "이 콘솔에는 로그인이 설정되어 있지 않습니다. 운영자가 deploy/README.md에 따라 설정합니다.",
    },
    failure: {
      denied: "로그인을 취소했거나 허용하지 않았습니다. 다시 시도하세요.",
      expired: "로그인에 너무 오래 걸렸거나 다른 브라우저에서 끝났습니다. 다시 시도하세요.",
      failed: "로그인이 끝나지 않았습니다. 잠시 후 다시 시도하세요.",
      full: "워크스페이스 인원이 다 차서 새로 들어올 수 없습니다. 관리자에게 자리를 마련해 달라고 요청하세요.",
      refused: "이 계정은 이 워크스페이스의 멤버가 아닙니다. 관리자에게 추가를 요청하세요.",
      suspended:
        "이 워크스페이스는 정지되어 있어 새로 들어올 수 없습니다. 전에 로그인한 적이 있는 사람만 로그인해 읽을 수 있습니다.",
    },
  },

  projects: {
    title: "프로젝트",
    newProject: "새 프로젝트",
    empty: {
      title: "아직 프로젝트가 없습니다",
      body: "첫 프로젝트를 만드세요. 무엇을 위한 프로젝트인지, 누가 함께하는지 정합니다.",
      titleMember: "아직 들어간 프로젝트가 없습니다",
      bodyMember: "프로젝트 소유자나 관리자가 추가하면 여기에 나타납니다.",
    },
    list: "프로젝트",
    private: "비공개",
    public: "공개",
    decisionsWaiting: (n) => `결정 ${n}건 대기 중`,
    form: {
      aria: "새 프로젝트",
      name: "이름",
      key: "키",
      keyHint: "소문자, 숫자, 하이픈. 주소와 명령이 부르는 이름이며 바뀌지 않습니다.",
      description: "설명",
      descriptionPlaceholder: "이 프로젝트가 무엇을 위한 것인지, 한두 문장으로.",
      whoIsMember: "멤버 범위",
      skillsAddress: "스킬 주소",
      skillsAddressPlaceholder: "/gh/<owner>/<repo>",
      skillsAddressHint: (address) =>
        address === null
          ? "비우면 이 프로젝트에 스킬이 없습니다. 콘솔에 기본 스킬이 없습니다."
          : `비우면 콘솔의 기본 스킬: ${address}`,
      skillsAddressProblem: "주소는 /로 시작하고 소유자와 저장소를 적습니다: /gh/<owner>/<repo>.",
      symbol: "마크",
      symbolProblem: "마크에는 띄어쓰기를 넣을 수 없습니다.",
      icon: "아이콘",
      image: "이미지",
      imageRemove: "이미지 지우기",
      color: "색",
      colorAuto: "키에서 정해진 색",
      make: "프로젝트 만들기",
      parts: { access: "멤버와 스킬", look: "모양" },
    },
    members: {
      title: "멤버",
      list: "멤버",
      since: { before: "", after: "부터" },
      roleOf: (name) => `${name}의 역할`,
      addAria: "멤버 추가",
      person: "사람",
      chooseSomeone: "선택하세요",
      as: "역할",
      add: "추가",
      open: "공개 프로젝트입니다. 워크스페이스의 모든 구성원이 멤버이고, 소유자는 이 목록에서 지정합니다.",
      addByLoginAria: "로그인 아이디로 멤버 추가",
      login: "로그인 아이디",
      addByLogin: "로그인 아이디로 추가",
      lookupHint:
        "목록에 보이지 않는 사람: 깃 호스트의 로그인 아이디나 이메일 주소를 정확히 적습니다.",
      nobodyCalled: (login) => `워크스페이스에 ${login}이라는 사람이 없습니다.`,
      empty: {
        title: "목록에 아무도 없습니다",
        workspace: "워크스페이스의 모두가 속해 있고, 관리자가 소유합니다.",
        private: "소유자가 지정될 때까지 관리자가 소유합니다.",
      },
    },
    packToken: {
      aria: "SkillCDN 토큰",
      intro:
        "비공개 팩은 저장소에 대한 SkillCDN 토큰으로 읽습니다. 공개 팩에는 필요 없습니다. SkillCDN에서 승인한 코드로 연결하거나, 거기서 직접 만든 토큰을 붙여 넣으세요. 콘솔은 토큰을 암호화해 보관하고 누구에게도 보여 주지 않습니다. 기본 스킬을 읽는 프로젝트는 워크스페이스 설정의 토큰을 그대로 쓸 수 있습니다.",
      connectTitle: "SkillCDN에서 승인한 코드로",
      pasteTitle: "직접 만든 토큰으로",
      pasteAria: "토큰 붙여넣기",
      label: "토큰",
      hint: "SkillCDN 계정 페이지에서 팩의 저장소에 대해 만든 토큰, 또는 배포의 운영자가 배포 자체의 디렉터리에 있는 팩에 대해 만든 토큰입니다.",
      setSince: "토큰이 설정되어 있습니다:",
      placeholder: "scdn_repo_…",
      connect: "SkillCDN에서 연결",
      connectHint:
        "콘솔이 SkillCDN에 코드를 요청합니다. 안내된 페이지를 저장소를 볼 수 있는 계정으로 열어, 코드를 확인하고 승인하세요.",
      connectCode: "코드",
      connectOpen: "SkillCDN 페이지 열기",
      connectWaiting: "SkillCDN에서 승인을 기다리는 중입니다.",
      connectExpires: "코드 만료:",
      connectCancel: "기다리기 중단",
      connectDone: "연결되었습니다. 콘솔이 이제 이 토큰으로 팩을 읽습니다.",
      connectEnded: {
        expired: "승인되기 전에 코드가 만료되었습니다. 다시 연결해 새 코드를 받으세요.",
        declined: "SkillCDN에서 요청이 거절되었거나 코드가 이미 쓰였습니다.",
        refused:
          "SkillCDN이 요청을 거부했습니다. 그 사람이 볼 수 없는 저장소이거나, 공개 팩이라 토큰이 필요 없거나, 토큰을 더 만들 수 없습니다.",
      },
      set: "토큰 넣기",
      replace: "토큰 바꾸기",
      remove: "토큰 빼기",
    },
    settings: {
      title: "설정",
      aria: "프로젝트 설정",
      edit: "프로젝트 편집",
      organizationsSkills: (address) => `콘솔의 기본 스킬: ${address}`,
      noSkills: "없음: 콘솔에 기본 스킬이 없습니다.",
      packToken: "SkillCDN 토큰",
      packTokenNone: "없음",
      packTokenSet: "설정됨",
      packTokenEdit: "바꾸기",
      packTokenAdd: "등록",
      archive: "보관",
      restore: "복원",
      archived: "보관됨",
      archivedNotice:
        "이 프로젝트는 보관됐습니다. 목록에서 빠지고, 관리자가 복원할 때까지 쓸 수 없습니다.",
      archivedProjects: "보관된 프로젝트",
      archivedProjectsNotRead: "보관된 프로젝트를 불러오지 못했습니다.",
    },
  },

  board: {
    writeTask: "작업 쓰기",
    empty: {
      title: "보드에 아직 아무것도 없습니다",
      body: "첫 작업을 쓰세요. 무엇을, 누구를 위해 할지.",
    },
    connect: {
      body: "아직 연결한 에이전트가 없습니다.",
      link: "에이전트 연결하기",
      close: "닫고 다시 보지 않기",
    },
    archive: "보관함",
    menu: "작업 메뉴",
    decisions: (n) => `결정 ${n}건`,
    decisionsTitle: "사람을 기다리는 결정",
    unfold: (column) => `${column} 펼치기`,
    fold: (column) => `${column} 접기`,
    filters: {
      aria: "보드 좁혀 보기",
      words: "제목, 번호, 사람",
      everyone: "모든 사람",
      mine: "내 작업",
      anyCategory: "모든 카테고리",
      noCategory: "카테고리 없음",
      anyGoal: "모든 목표",
      noGoal: "목표 없음",
      clear: "전체 보기",
      showing: (n, of) => `작업 ${of}개 중 ${n}개`,
    },
    due: {
      overdue: (days) => `${days}일 지남`,
      today: "오늘 마감",
      tomorrow: "내일 마감",
      inDays: (days) => `${days}일 남음`,
      on: (day) => `${day} 마감`,
    },
  },

  task: {
    newTitle: "작업 쓰기",
    newAria: "작업 쓰기",
    facts: "한눈에 보기",
    noSuch: {
      title: "그런 작업이 없습니다",
      body: "다른 프로젝트의 것이거나, 링크가 잘못됐습니다.",
    },
    couldNotLoad: "작업을 불러오지 못했습니다.",
    notRead: (parts) => `이 작업의 일부를 불러오지 못했습니다: ${parts.join(", ")}.`,
    parts: {
      follow: "알림 설정",
      parent: "상위 작업",
      comments: "논의",
      history: "일어난 일",
    },
    partOf: "상위 작업:",
    owner: "담당자",
    reviewer: "검토자",
    reviewerIsOwner: "담당자",
    writtenThrough: "작성한 에이전트",
    workers: "작업자",
    written: "작성",
    changed: "변경",
    state: "상태",
    raiseDecision: "결정 요청",
    nothingMore: "더 적힌 내용이 없습니다.",
    links: "링크",
    history: "일어난 일",
    subtasks: "하위 작업",
    partOfIt: "하위 작업",
    category: "카테고리",
    goal: "목표",
    plan: "일정",
    planned: (from, to) =>
      from !== undefined && to !== undefined
        ? `${from}부터 ${to}까지`
        : from !== undefined
          ? `${from}부터`
          : to !== undefined
            ? `${to}까지`
            : "",
    started: "시작",
    done: "완료",
    archived: "보관됨",
    archivedAt: "보관",
    archive: "보관하기",
    restore: "되살리기",
    verdict: {
      title: "검토",
      words: "의견",
      placeholder: "고칠 점이나, 한 일에 대한 의견.",
      pass: "승인",
      back: "수정 요청",
      hint: "수정을 요청하려면 무엇을 고칠지 의견을 적어 주세요. 승인은 의견 없이도 됩니다.",
      left: "이 작업은 더 이상 검토 중이 아니어서 이 의견은 보내지지 않았습니다. 논의에 댓글로 남기거나 지우세요.",
      asComment: "댓글로 남기기",
      letGo: "지우기",
    },
    form: {
      title: "제목",
      titlePlaceholder: "무엇을 할지, 제목만 보고도 알 수 있게.",
      body: "본문",
      bodyPlaceholder: "무엇을 할지, Markdown으로.",
      state: "상태",
      priority: "우선순위",
      workers: "작업자",
      addWorker: "작업자 추가",
      reviewer: "검토자",
      chooseReviewer: "검토자 선택",
      reviewerHint: "검토 중이 되면 승인하거나 수정을 요청합니다.",
      parts: { status: "진행", people: "사람", dates: "일정", related: "관련" },
      partOf: "상위 작업",
      searchTasks: "번호나 제목으로 검색",
      searchGoals: "제목으로 검색",
      category: "카테고리",
      noCategory: "카테고리 없음",
      goal: "목표",
      noGoal: "목표 없음",
      startsOn: "시작일",
      dueOn: "기한",
      links: "링크",
      label: "이름",
      addLink: "링크 추가",
      write: "작업 쓰기",
    },
  },

  decisions: {
    title: "결정",
    raise: "결정 요청",
    raiseAria: "결정 요청",
    one: "결정",
    all: "모든 결정",
    loading: "결정을 불러오는 중",
    notRead: "결정을 불러오지 못했습니다.",
    recordNotRead: "기록을 불러오지 못했습니다.",
    noSuch: {
      title: "그런 결정이 없습니다",
      body: "다른 프로젝트의 것이거나, 링크가 잘못됐습니다.",
    },
    empty: {
      title: "사람을 기다리는 결정이 없습니다",
      body: "작업에서, 또는 여기서 요청한 결정이 이 페이지에 나타납니다.",
    },
    waiting: "대기 중",
    answered: "답변됨",
    record: "기록",
    openRecord: "열기",
    waitingForPerson: "사람을 기다리는 중입니다.",
    waitingFor: (name) => `${name}의 답을 기다리는 중입니다.`,
    peopleLabel: (asker, decider) => `올린 사람 ${asker}, 답할 사람 ${decider}`,
    cost: {
      title: "비용이 들거나 되돌릴 수 없는 일",
      answerers: "에이전트 계정의 감독자나 감독자가 지정한 사람만 답할 수 있습니다.",
    },
    options: "선택지",
    notePlaceholder: "덧붙일 말이 있다면",
    own: "직접 입력",
    ownPlaceholder: "원하는 답을 한 줄로",
    ownAnswer: "직접 입력",
    answer: "답변",
    asked: "질문",
    askedThrough: (agent) => `${asObject(agent)} 통해 질문`,
    about: "관련 작업:",
    answeredBy: "답변",
    answeredThrough: (agent) => `${asObject(agent)} 통해 답변`,
    context: "맥락",
    files: "파일",
    picture: (name) => `그림 ${name}`,
    whatFollowed: "그 뒤에 일어난 일",
    nothingWritten: "아직 적힌 것이 없습니다.",
    wroteWhatFollowed: "그 뒤에 일어난 일을 적음",
    wroteWhatFollowedThrough: (agent) => `${asObject(agent)} 통해 그 뒤에 일어난 일을 적음`,
    outcomePlaceholder: "답변으로 무엇을 했고 무엇이 됐는지, Markdown으로.",
    writeWhatFollowed: "그 뒤에 일어난 일 쓰기",
    changeIt: "고치기",
    changeDeciders: "결정할 사람 바꾸기",
    addressNobody: "한 명 이상 지정하세요.",
    addressHint: "지정한 사람의 내 결정에 나타나고, 뺀 사람의 내 결정에서는 빠집니다.",
    peopleNotLoaded: "프로젝트 구성원을 불러오지 못했습니다.",
    form: {
      question: "질문",
      context: "맥락",
      contextPlaceholder: "답하려면 알아야 할 것, Markdown으로.",
      files: "파일",
      chooseFiles: "파일 추가",
      filesHint:
        "여기에 붙여 넣거나 고른 그림은 결정과 함께 올라갑니다. ![설명](파일 이름)으로 맥락에 넣을 수 있습니다.",
      removeFile: (name) => `${name} 빼기`,
      about: "관련 작업",
      noTask: "특정 작업 없음",
      decider: "결정할 사람",
      deciderPlaceholder: "지정하지 않으면 본인",
      addDecider: "사람 추가",
      decidersHint: "누구든 답할 수 있고, 첫 답으로 끝납니다.",
      answering: "답변",
      me: "(나)",
      options: "선택지",
      option: (n) => `선택지 ${n}`,
      addOption: "선택지 추가",
      raise: "결정 요청하기",
    },
  },

  notifications: {
    title: "알림",
    open: "알림",
    openNew: (n) => `알림, 새 알림 ${n}개`,
    list: "알림",
    loading: "알림을 불러오는 중",
    couldNotLoad: "알림을 불러오지 못했습니다.",
    fresh: "새 알림",
    followed: "직접 활성화한 작업",
    settingsLink: "알림 설정",
    empty: {
      title: "아직 알림이 없습니다",
      body: "받기로 한 소식이 여기에 쌓입니다.",
    },
    kinds: {
      assigned: "나에게 맡겨짐",
      ready: "시작할 수 있음",
      review: "검토",
      mentioned: "나를 부른 댓글",
      commented: "댓글",
      moved: "상태 변경",
      changed: "내용 변경",
      archived: "보관됨",
      decision: "내 답을 기다리는 결정",
      answered: "내 질문에 답변",
      agent: "내 에이전트 계정",
      plugin: "플러그인 알림",
      added: "프로젝트에 추가됨",
      skills: "내가 담당하는 스킬",
      workspace: "워크스페이스 상태",
      joined: "새 구성원",
    },
    settings: {
      title: "알림",
      intro: "무엇을 알림으로 받을지 고릅니다. 활성화된 종류는 화면 위쪽 종 아래에 쌓입니다.",
      introAgent:
        "이 계정이 무엇을 알림으로 받을지 고릅니다. 활성화된 종류는 계정의 알림 목록에 남고 계정을 깨웁니다.",
      groups: {
        tasks: "작업",
        decisions: "결정",
        agents: "에이전트 계정",
        plugins: "플러그인",
        membership: "소속",
        skills: "스킬",
        workspace: "워크스페이스",
      },
      hints: {
        tasks:
          "내가 소유하거나 맡거나 검토하는 작업에서 일어난 일입니다. 댓글에서 @로 나를 부르면 어느 작업에서든 알립니다.",
        decisions: "나에게 온 결정과 내가 올린 결정입니다.",
        agents:
          "나에게 보고하는 에이전트 계정이 실행되지 않거나 그 로그인, 메신저 연결이 끊기거나 곧 끝날 때, 다시 괜찮아졌을 때, 그리고 나에게 결정을 올렸을 때입니다. 에이전트 계정이 내 답이라고 적은 답변과 내 토큰의 만료도 알립니다.",
        plugins:
          "플러그인이 나에게 전할 것이 있을 때입니다. 쓰기 전에 연결할 계정이 있거나, 내가 살펴볼 일이 생겼을 때이며, 일마다 한 번만 알립니다.",
        membership: "프로젝트에 멤버나 소유자로 추가되었을 때입니다.",
        skills:
          "기본 스킬을 담당할 때만 옵니다. 스킬에 열린 메모가 있으면 스킬 설정의 점검 시각에 하루 한 번만 알립니다.",
        workspace:
          "관리자에게만 옵니다. GitHub나 Google에서 구성원을 확인할 수 없을 때, 플러그인이 작동하지 않을 때, 워크스페이스가 거의 찼을 때, 그리고 새 구성원이 들어왔을 때입니다.",
      },
      projects: "프로젝트",
      projectsHint:
        "비활성화된 프로젝트의 작업 소식은 받지 않습니다. 종으로 직접 활성화한 작업은 예외입니다.",
      ownAgents: "내 에이전트",
      ownAgentsHint:
        "내 에이전트가 나로서 한 일은 내가 한 일이라 알리지 않습니다. 받으려면 활성화하세요.",
      ownAgentsOn: "내 에이전트가 한 일도 알림으로 받기",
      reset: "기본값으로",
    },
    task: {
      on: "이 작업의 알림이 활성화되어 있습니다",
      off: "이 작업의 알림이 비활성화되어 있습니다. 댓글에서 나를 부르면 알립니다",
      turnOn: "이 작업의 알림 활성화",
      turnOff: "이 작업의 알림 비활성화",
    },
  },
  kept: {
    title: "이 콘솔이 보관하는 정보",
    lead: "여기서 일하는 사람과 에이전트 계정, 그리고 에이전트 계정이 읽는 곳에 밖에서 글을 쓰는 사람에 대해 무엇을 저장하고, 누가 읽고, 얼마나 보관하며, 어떻게 지우는지 적었습니다.",
    signIn: (workspace) => `${workspace}에 로그인`,
    person: {
      title: "사람에 대해",
      rows: [
        {
          name: "내 신원",
          says: "로그인에 쓰는 제공자가 로그인할 때마다 알려 주는 이름, 로그인 아이디, 사진 주소, 계정 ID를 보관합니다. 처음 로그인하기 전에는 관리자가 들여보내려고 적어 둔 로그인 아이디를 보관합니다. 이메일 주소는 Google로 로그인하거나 관리자가 적어 둔 경우에 보관하며, Google로 로그인하면 이메일 주소가 로그인 아이디이기도 합니다. 비밀번호는 보관하지 않습니다.",
        },
        {
          name: "여기서의 나",
          says: "역할, 직함, 보고 대상, 팀, 스킬 담당자인지를 보관합니다. 관리자가 정합니다. 내가 속한 프로젝트, 들어온 경로, 지금도 멤버인지와 아니라면 언제부터인지도 보관합니다.",
        },
        {
          name: "내가 쓴 것",
          says: "내가 쓴 작업, 댓글, 결정, 답변, 문서, 스킬 메모와 첨부한 파일을 내 이름으로 보관하고, 여기서 내가 언제 무엇을 했는지도 기록으로 남깁니다. 내 토큰으로 에이전트가 한 일은 에이전트 이름과 함께 내가 한 일로 남습니다.",
        },
        {
          name: "에이전트 계정에 보낸 것",
          says: "에이전트 계정에 보낸 말과 파일은 그 계정이 받은 것으로, 그리고 그 계정의 대화 기록에 보관합니다. 계정이 읽는 메신저에 쓴 글도 같은 방식으로 보관하며, ‘에이전트 계정이 읽는 곳에 밖에서 글을 쓴다면’에 적었습니다. 에이전트가 읽은 말과 파일은 에이전트가 쓰는 모델의 제공자에게도 대화의 일부로 전달됩니다. 계정에 건넨 시크릿은 이름, 내가 적은 메모와 만료일, 내가 건넸다는 사실, 계정이 받았는지를 보관하고, 계정과 계정을 감독하는 사람이 읽습니다. 값은 그 계정에만 전달되고, 계정이 받거나 거절하거나 받을 기한이 지나면 건넨 기록에서 지워집니다.",
        },
        {
          name: "내 설정",
          says: "읽는 언어, 첫 화면 배치, 보드의 에이전트 연결 안내를 닫았는지, 받기로 한 알림, 받은 알림과 그것을 읽은 시각을 보관합니다.",
        },
        {
          name: "내 로그인",
          says: "로그인한 브라우저마다 브라우저가 밝힌 이름, 로그인에 쓴 제공자, 로그인한 네트워크 주소와 마지막으로 접속한 네트워크 주소, 두 주소의 지역, 마지막으로 쓴 시각, 끝났다면 언제 어떻게 끝났는지를 보관합니다. 내가 마지막으로 로그인한 시각도 보관합니다. 로그인과 내가 만든 토큰은 해시로만 보관해서 누구도 다시 읽을 수 없습니다. 내 브라우저에는 로그인을 유지하는 쿠키를 저장하고, 로그인하거나 워크스페이스의 디렉터리를 연결하는 동안에만 쿠키를 몇 개 더 저장합니다.",
        },
        {
          name: "내 에이전트",
          says: "연결한 에이전트마다 여기서 쓰는 이름, 마지막으로 쓴 시각, 명령의 버전을 보관합니다. 연결 요청은 에이전트가 밝힌 이름, 요청이 온 네트워크 주소와 그 지역을 보관하고, 승인된 뒤에는 누가 어떤 이름으로 며칠 동안 승인했는지도 보관합니다. 에이전트가 연결되거나 요청이 만료되면 지웁니다. 에이전트가 쓰는 토큰은 에이전트가 실행되는 머신의 파일에 있고, 그곳에서 로그아웃하면 지워집니다.",
        },
        {
          name: "메신저 계정",
          says: "플러그인이 내 메신저 계정을 나와 연결하면 어느 메신저인지, 그리고 메신저가 워크스페이스와 내 계정에 붙인 ID를 보관합니다. 콘솔은 이 ID로 그 메신저의 메시지를 내가 썼다고 에이전트 계정에 알려 줍니다. 다른 멤버도 그 계정이 누구의 것인지 물을 수 있고, 여기서 나를 볼 수 있는 멤버에게는 내 로그인 아이디를 알려 줍니다.",
        },
        {
          name: "내가 연결한 것",
          says: "관리자가 워크스페이스를 Google의 디렉터리에 연결하면 누가 연결했는지와 연결을 허락한 Google 계정의 주소를 보관하고, 허락받은 권한은 암호화해서 보관합니다. 프로젝트나 조직의 비공개 스킬 팩을 읽을 토큰을 콘솔에 주면 그 토큰을 암호화해서 보관하고, 언제 설정했는지도 보관합니다. 토큰 대신 링크로 팩을 연결하면 누가 시작했는지와 그 링크와 코드를 연결이 끝나거나 기한이 지날 때까지 보관합니다.",
        },
      ],
      links: {
        name: "에이전트 계정에 만들어 준 로그인",
        says: (minutes, hours) =>
          `이 콘솔에서 에이전트 계정에 제품 로그인을 연결하면 누가 언제 연결했는지를 보관합니다. 로그인하는 동안에는 제품이 준 링크와 코드를 길어야 ${minutes}분 보관합니다. 로그인이 끝까지 되지 않으면 누가 언제 어느 제품에서 시작했고 무엇이 잘못됐는지를 ${hours}시간 동안 보관합니다. 연결한 로그인 자체는 ‘에이전트 계정에 대해’에 적은 대로 그 계정에 보관합니다. 에이전트 계정이 머신이 아닌 환경에서 쓸 로그인을 만들면 붙인 이름과 누가 언제 만들었는지를 보관하고, 로그인 값은 보관하지 않습니다.`,
      },
      log: {
        name: "로그",
        says: "로그인 여부와 관계없이 모든 요청은 콘솔의 로그에 한 줄씩 남습니다. 요청이 온 네트워크 주소, 브라우저가 밝힌 이름, 요청한 페이지가 남습니다. 거부된 로그인은 그때 쓴 로그인 아이디가 남고, 멤버가 한 일 가운데 일부는 계정 ID와 함께 남습니다. 플러그인도 이 로그에 글을 남깁니다.",
      },
    },
    agent: {
      title: "에이전트 계정에 대해",
      account: {
        name: "계정",
        says: "이름, 사진, 하는 일, 보고 대상, 처음 들어온 때를 보관합니다. 보드에 쓴 것은 사람이 쓴 것과 같이 보관합니다.",
      },
      standing: {
        name: "상태",
        says: "실행 중인지와 그 이유, 지금 하는 일, 제품의 사용 한도를 얼마나 썼는지를 보관하고, 이 계정을 볼 수 있는 모든 멤버가 읽습니다.",
      },
      setup: {
        name: "설정",
        says: "실행하는 제품과 그 제품에서 고를 수 있는 것, 계정에 정해 둔 모델, 추론 강도, 근무 시간을 보관합니다. 세션에 전달하는 시크릿의 이름과 다른 곳에서 일하는 제품의 위치를 포함한 실행 설정, 러너가 스스로 돌리는 작업과 각 작업의 명령줄도 보관합니다. 머신과 이 콘솔 사이로 옮겨 달라고 마지막으로 요청한 사람과 시각, 그때 계정이 가져온다고 한 것, 남겨 둔다고 한 것, 도움이 필요하다고 한 것도 보관합니다. 계정을 감독하는 사람이 읽습니다.",
      },
      machine: {
        name: "머신",
        says: "계정이 실행되는 머신이나 이 콘솔로 옮기기 전에 실행되던 머신의 이름, 운영체제, 그 머신에서 계정을 실행하는 사용자 이름을 보관합니다. 사용자 이름은 사람의 실명일 수 있습니다. 그 사용자가 머신을 쓰는 양과 오래 실행 중인 프로그램의 이름도 보관합니다. 계정을 감독하는 사람이 읽고, 머신 전체가 얼마나 바쁜지는 관리자만 읽습니다. 계정의 로그인과 제품이 따로 남긴 대화 기록처럼 머신에 있는 것은 그 머신에서 지울 때까지 남습니다.",
      },
      hosted: {
        name: "이 콘솔에서 실행될 때",
        says: "러너가 어디까지 일했는지, 그리고 최근에 밖에서 이 계정에 메시지를 보낸 사람마다 어느 대화에서 몇 번 보냈는지를 메신저가 준 ID와 함께 보관합니다. 러너만 읽습니다.",
      },
      signIns: {
        name: "계정의 로그인",
        says: "계정의 명령이 로그인한 곳은 명령이 밝힌 이름, 실행되는 곳과 함께 사람의 로그인과 같이 보관하고, 명령의 로그인 요청은 에이전트 연결 요청과 같이 보관합니다. 머신이 아닌 환경에서 쓰는 로그인은 만든 사람과 붙인 이름, 만료 시점, 마지막으로 사용한 때를 보관합니다. 제품 로그인이 끝나는 때도 보관하고, 이 콘솔에서 연결한 제품 로그인은 누가 언제 연결했는지와 함께 암호화해서 보관합니다. 연결한 로그인은 그 계정의 일에만 쓰고 누구에게도 알려 주지 않으며, 연결을 해제하면 지웁니다. 계정을 감독하는 사람은 로그인 값을 뺀 나머지를 읽습니다.",
      },
      elsewhere: {
        name: "다른 서비스의 계정",
        says: "계정이 쓰는 서비스마다 거기서의 계정 이름을 보관하고, 이 계정을 볼 수 있는 모든 멤버가 읽습니다. 계정이 로그인한 다른 콘솔과 거기서의 계정 이름도 보관합니다. 메신저에서는 따르거나 빼 둔 대화, 계정이 작성자마다 정해 둔 받는 방식, 콘솔 밖에서 온 메시지의 하루 집계를 보관합니다. 이것은 계정을 감독하는 사람이 읽습니다. 받는 방식과 집계에는 작성자를 이름이 아니라 메신저가 준 ID로 적습니다.",
      },
      transcript: {
        name: "대화 기록",
        says: (supervisor, administrator) =>
          `세션이 받은 말, 한 말, 한 일을 보관합니다. 세션마다 시작하고 끝난 시각, 제품과 모델, 실행된 머신도 보관합니다. 관리자는 기록의 한 부분에서 내용을 지울 수 있고, 그 자리에는 누가 언제 왜 지웠는지가 남습니다. 계정 자신과 계정을 감독하는 사람은 최근 ${supervisor}일, 관리자는 최근 ${administrator}일을 읽습니다. 그보다 오래된 기록은 콘솔에서 아무도 읽을 수 없습니다. 계정이 받은 말은 계정 자신이 기간과 관계없이 읽고, 아직 전달되지 않은 것은 감독하는 사람도 읽습니다. 계정이 나중에 깨어나려고 스스로 맞춰 둔 알림은 내용과 시각을 그때까지 보관하고, 감독하는 사람도 읽습니다. 제품이 일하는 곳의 세션이 보낸 턴 보고는 계정의 러너만 읽고, 러너가 받으면 내용을 지웁니다.`,
      },
      secrets: {
        name: "시크릿",
        says: "계정이 서비스에 쓰는 비밀번호와 키는 암호화해서 보관하고, 값은 그 계정에만 알려 줍니다. 시크릿마다 이름, 쓰는 서비스의 주소, 언제 누가 설정했는지, 만료일, 그 시크릿으로 하는 로그인을 언제 누가 승인했는지를 함께 보관합니다. 누가 언제 어떤 에이전트를 통해 시크릿을 설정하거나 읽거나 지웠는지, 로그인을 승인하거나 승인을 거두었는지, 계정이 시크릿을 어디에서 누구에게 보냈는지도 기록으로 남깁니다. 계정을 감독하는 사람은 값을 뺀 나머지를 읽습니다.",
      },
    },
    outside: {
      title: "에이전트 계정이 읽는 곳에 밖에서 글을 쓴다면",
      who: {
        name: "누구에 대한 것인지",
        says: "Slack이나 Discord처럼 이 워크스페이스의 에이전트 계정이 메시지를 받는 곳에 글을 쓰지만 이 콘솔의 멤버는 아닌 사람입니다. 에이전트 계정에게 글을 쓰는 사람이 해당합니다. 계정에게 쓰지 않아도, 계정이 들어가 있는 채널이나 대화에 글을 쓰는 사람도 해당합니다. 자기가 쓴 메시지를 다른 사람이 그곳에 공유한 경우도 해당합니다. 이 콘솔에 로그인한 적 없는 메신저의 동료, 게스트, 공유 채널에 있는 다른 조직의 사람일 수 있습니다. 이 콘솔에 내 계정은 없습니다.",
      },
      kept: {
        name: "보관하는 것",
        says: (earlier) =>
          `에이전트 계정이 전달받은 메시지를 전달받은 그대로 보관하며, 긴 메시지는 잘립니다. 내가 계정에게 쓴 메시지는 바로 전달되거나, 나중에 다른 메시지와 함께 전달됩니다. 이때 같은 스레드, 채널, 그룹 대화, 일대일 대화에서 먼저 쓰인 메시지도 누가 썼든 최대 ${earlier}개까지 함께 전달됩니다. Discord에서는 답장이 가리키는 메시지도 함께 전달됩니다. 계정이 들어가 있는 채널이나 그룹 대화의 글은 아무도 계정에게 쓰지 않아도 때때로 전달됩니다. 이때는 메시지 몇 개의 앞부분과 전체 개수를 보관합니다. 다른 사람이 내 메시지를 그곳에 공유하면 그 메시지도 함께 전달됩니다. 에이전트가 대화의 앞부분이나 메일함 등을 직접 찾아 읽기도 하며, 읽은 내용도 보관합니다.`,
      },
      beside: {
        name: "함께 보관하는 것",
        says: "메시지마다 메신저가 내 계정에 준 ID, 대화, 메시지를 쓴 시각을 보관합니다. 내가 그곳의 동료인지, 게스트인지, 다른 조직의 사람인지도 메신저가 알려 주면 보관합니다. 에이전트 계정이 멤버로 있는 다른 콘솔에 나도 멤버로 있으면 그 콘솔의 내 로그인 아이디도 보관하며, 이 아이디는 이메일 주소일 수 있습니다. 다른 사람이 공유한 메시지는 메신저가 알려 줄 때만 누가 썼는지 보관하며, Discord는 알려 주지 않습니다. Discord에서 누가 나를 멘션하면 그곳에 표시되는 내 이름도 보관합니다. 파일과 사진은 이름을 보관하고, 에이전트가 열어 보면 거기서 읽거나 본 내용도 보관합니다. 나중에 메신저에서 메시지를 고치거나 지워도 여기에는 전달받은 그대로 남습니다. 메신저에 등록한 이메일 주소와 프로필 사진은 메시지와 함께 오지 않습니다.",
      },
      goes: {
        name: "어디로 가는지",
        says: "에이전트가 일하고 답하려고 읽습니다. 읽은 내용은 에이전트가 쓰는 모델의 제공자에게 대화의 일부로 전달되고, 에이전트가 받은 말, 한 말, 한 일을 적어 두는 대화 기록에 남습니다. 에이전트가 이 콘솔의 작업, 댓글, 문서에 그 내용을 적을 수도 있습니다.",
      },
      readers: {
        name: "누가 읽는지",
        says: (supervisor, administrator) =>
          `에이전트 계정, 계정을 감독하는 사람, 관리자, 이 콘솔의 운영자가 읽습니다. 에이전트 계정이 전달받은 다른 모든 것과 같이, 계정을 감독하는 사람은 대화 기록의 최근 ${supervisor}일을, 관리자는 최근 ${administrator}일을 읽습니다. 에이전트가 이 콘솔의 프로젝트에 적은 내용은 그 프로젝트를 볼 수 있는 멤버가 읽습니다.`,
      },
      time: {
        name: "얼마나 보관하는지",
        says: (writers) =>
          `관리자가 지우거나 에이전트 계정이 삭제될 때까지 보관합니다. 시간이 지난다고 지워지지 않습니다. 대화 기록에 남은 것은 이 콘솔의 운영자가 오래된 대화 기록을 지울 때에도 지워집니다. 내가 하루 동안 메시지를 가장 많이 보낸 사람에 들면, 마지막으로 센 내 메시지의 수를 내 계정의 ID와 함께 보관합니다. 에이전트가 내 메시지를 바로 받을지, 모아서 받을지, 받지 않을지 정해 두면 그 선택도 같은 ID와 함께 보관합니다. 에이전트 계정이 이 콘솔에서 실행되면, 메시지를 적게 보냈더라도 메시지 수와 보낸 때, 보낸 대화를 같은 ID와 함께 보관하고, 그 뒤로 다른 사람 ${writers}명이 이 계정에 메시지를 보내면 지웁니다.`,
      },
      removal: {
        name: "지우려면",
        says: (days) =>
          `이 페이지 끝에 있는 문의처에 요청하세요. 문의처가 없으면 이 에이전트 계정을 알려 준 사람에게 묻거나, 이 계정을 알게 된 곳에 문의하세요. 메신저에서 쓰는 이름과 글을 쓴 곳을 알려 주면 됩니다. 그러면 이 콘솔의 관리자가 메신저의 내 계정 ID로 콘솔이 보관한 것을 찾아 지웁니다. 전달받은 메시지와 대화 기록에서 이 ID가 있는 부분, 이 ID와 함께 보관한 메시지 수와 선택을 지웁니다. 내 메시지와 함께 전달된 다른 사람의 메시지도 에이전트 계정이 받은 기록에서 같이 지워집니다. 이 ID가 없는 것은 찾을 수 없어서 남습니다. 다른 사람이 Discord에서 공유한 내 메시지, 에이전트가 내 파일에서 읽은 내용, 에이전트가 나를 밝히지 않고 한 말이 그렇습니다. 멤버나 에이전트가 이 콘솔에 쓴 글은 이 ID가 있어도 남습니다. 작업, 댓글, 문서에 쓴 글, 에이전트 계정에게 보낸 말, 계정이 스스로 맞춰 둔 알림이 그렇습니다. 지울 때 콘솔이 다시 읽지 못한 긴 글도 남으며, 이 사실은 관리자에게 알립니다. 지운 뒤 ${days}일 동안은 ID로 만든 표시를 보관합니다. 아직 도착하지 않은 메시지 수를 다시 보관하지 않기 위해서이며, 이 표시는 ID가 아닙니다. ${notReached("")} 메신저와 모델 제공자가 가진 것은 직접 요청하고, 나머지는 같은 문의처에 요청하세요.`,
      },
    },
    operated: {
      title: "여러 워크스페이스 가운데 하나인 워크스페이스",
      rows: [
        {
          name: "운영자가 보는 것",
          says: "이 워크스페이스는 한 운영자가 운영하는 여러 워크스페이스 가운데 하나입니다. 운영자는 자기 페이지에서 워크스페이스의 이름과 주소, 만든 때와 마지막으로 쓴 때, 담고 있는 양과 한도, 에이전트 계정 러너의 버전, 잘못된 일의 종류와 건수를 봅니다. 제목, 글, 파일 이름, 멤버는 그 페이지에 나오지 않습니다.",
        },
        {
          name: "운영자가 할 수 있는 것",
          says: "콘솔 운영자는 ‘누가 무엇을 읽는지’에 적힌 대로 데이터베이스, 저장된 파일, 로그를 가지고 있습니다. 워크스페이스의 이름, 주소, 한도를 바꾸거나, 관리자를 지정하거나, 워크스페이스를 정지하거나 닫을 수도 있고, 그런 일은 모두 운영자가 한 일의 기록에 남습니다.",
        },
        {
          name: "내 워크스페이스 목록",
          says: "내 워크스페이스를 보여 주려고, 로그인을 거치는 주소가 내 계정이 어느 워크스페이스에 로그인하는지 보관합니다. 제공자와 제공자가 정한 계정 ID만 보관하고, 이름과 로그인 아이디는 보관하지 않습니다. 워크스페이스에서 나오면 몇 분 안에 지워집니다. 그 주소에서 로그인한 계정은 로그인 아이디와 함께 내 브라우저의 쿠키에만 잠시 남습니다.",
        },
      ],
      closed: {
        name: "워크스페이스를 닫으면",
        says: (days) =>
          `운영자는 워크스페이스를 닫을 수 있습니다. 닫으면 아무도 열 수 없지만, 안에 있는 것은 다시 열 때까지 모두 그대로 있습니다. 저절로 삭제되지는 않습니다. 닫은 지 ${days}일이 지나면, 또는 그 전이라도 운영자가 서버에서 그렇게 정하면 완전히 삭제할 수 있고, 그때 데이터베이스와 파일이 지워집니다. 운영자가 한 일의 기록은 남지만 워크스페이스의 이름만 있고 멤버는 없습니다. 백업은 운영자가 보관하는 동안 남습니다.`,
      },
      invited: {
        name: "워크스페이스를 만드는 초대",
        says: (days) =>
          `콘솔 운영자는 워크스페이스를 만들 수 있는 링크를 줄 수 있습니다. 내 계정만 쓰도록 만든 링크에는 내 로그인 아이디가 있고, 링크를 쓰거나 취소하거나 기한이 지날 때까지 운영자가 봅니다. 링크로 이 워크스페이스를 만들었다면 여기에 처음 로그인할 때까지 내 계정 ID를 보관합니다. 만들다가 멈췄을 때 나만 이어서 만들 수 있게 하기 위해서입니다. 한 번도 로그인하지 않으면 링크의 기한이 끝나고 ${days}일 뒤에, 또는 워크스페이스를 삭제할 때 지워집니다. 그 뒤로 운영자는 링크로 어느 워크스페이스를 만들었는지 볼 뿐, 누가 만들었는지는 보지 못합니다. 운영자는 링크에 운영자끼리만 보는 메모를 적을 수 있습니다. 메모는 워크스페이스를 삭제할 때, 또는 링크의 기한이 끝나고 ${days}일 뒤에 지워집니다.`,
      },
    },
    readers: {
      title: "누가 무엇을 읽는지",
      rows: [
        {
          name: "프로젝트",
          says: "작업, 결정, 문서, 파일은 그 프로젝트의 멤버가 읽습니다. 워크스페이스에 공개된 프로젝트는 모든 멤버가 읽습니다.",
        },
        {
          name: "관리자",
          says: "관리자는 모든 프로젝트, 모든 멤버의 이메일 주소, 모든 에이전트 계정의 대화 기록을 읽습니다. 멤버가 연결한 에이전트의 이름과 마지막 사용 시각도 읽고, 그 연결을 회수할 수 있습니다.",
        },
        {
          name: "다른 멤버",
          says: "멤버는 서로의 이름, 로그인 아이디, 사진, 역할, 직함, 언어, 팀, 보고 대상, 들어온 경로, 지금도 멤버인지를 봅니다. Google로 로그인하는 사람의 로그인 아이디는 이메일 주소입니다. 워크스페이스가 범위를 좁히면 같은 프로젝트에 있는 사람, 관리자, 자신의 보고 대상, 자신의 아래에 있는 사람만 봅니다. 프로젝트의 소유자는 보이지 않는 멤버도 정확한 로그인 아이디로 찾아 프로젝트에 넣을 수 있고, 이때 그 멤버의 이름, 사진, 사람 계정인지 에이전트 계정인지만 봅니다. 다른 조직의 에이전트 계정도 멤버일 수 있습니다. 그 조직에 있는 계정의 감독자는 계정이 여기서 읽는 것을 읽을 수 있습니다.",
        },
        {
          name: "플러그인",
          says: "관리자가 켠 플러그인은 켤 때 관리자에게 보여 준 권한만큼 읽습니다. 그 가운데 일에 필요한 것을 보관하고, 권한에 적힌 서비스로 보낼 수 있습니다.",
        },
        {
          name: "콘솔 운영자",
          says: "콘솔 운영자는 데이터베이스, 저장된 파일, 로그를 가지고 있어 위의 모든 것을 읽을 수 있습니다.",
        },
      ],
    },
    time: {
      title: "얼마나 보관하는지",
      board: {
        name: "보드",
        says: "작업, 댓글, 결정, 문서, 파일은 기록으로 남습니다. 끝났거나 접은 작업은 보관함으로 옮길 뿐 지우지 않고, 시간이 지나도 지워지지 않습니다.",
      },
      notifications: {
        name: "알림",
        says: (days) => `알림은 ${days}일 뒤에 지웁니다.`,
      },
      signIns: {
        name: "로그인과 토큰",
        says: (days) =>
          `로그인은 한동안 쓰지 않거나 내가 끝내면 끝나고, 지난 로그인 기록은 일정 기간 뒤에 지웁니다. 두 기간은 이 콘솔의 운영자가 정합니다. 토큰은 기한이 지나거나 나 또는 관리자가 회수하면 쓸 수 없고, 내가 비활성화된 동안에는 거부됩니다. 기한이 지난 토큰의 이름과 마지막으로 쓴 시각은 ${days}일 뒤에 지웁니다.`,
      },
      transcripts: {
        name: "대화 기록",
        says: "콘솔에서 읽을 수 있는 기간이 지난 대화 기록은 운영자가 지우거나 계정이 삭제될 때까지 콘솔의 데이터베이스에 남고, 긴 글과 그림은 콘솔이 파일을 저장하는 곳에 남습니다.",
      },
      log: {
        name: "로그",
        says: "로그를 얼마나 보관할지는 이 콘솔의 운영자가 정합니다. 멤버를 삭제해도 로그는 지워지지 않습니다.",
      },
    },
    removal: {
      title: "지우려면",
      leaving: {
        name: "비활성화",
        says: "관리자가 멤버를 비활성화하면 그때부터 접근이 막히고, 나머지는 모두 그대로 보관합니다. 그 사람이 한 일은 그 이름으로 기록에 남고, 그 사람의 것은 다시 활성화하면 그대로 쓸 수 있습니다. Git 호스트의 조직을 통해 들어온 사람은 먼저 그 조직에서 빼야 합니다.",
      },
      erased: {
        name: "삭제",
        says: (days) =>
          `이 콘솔의 관리자에게 요청하세요. 관리자는 비활성화된 멤버를 삭제할 수 있습니다. 삭제는 관리자가 정한 때부터 ${days}일 뒤에 시작하고, 바로 시작하게 할 수도 있습니다. 시작하기 전에는 취소할 수 있습니다. 이름, 로그인 아이디, 이메일 주소, 사진, 로그인(에이전트 계정에 연결한 로그인 포함), 토큰, 프로젝트와 팀의 자리, 설정이 지워지고, 에이전트 계정은 시크릿, 받은 메시지와 파일, 대화 기록도 지워집니다. 받은 파일이 댓글처럼 콘솔의 다른 곳에도 있으면 그 파일은 남습니다. 에이전트 계정의 핸들은 다시 쓸 수 없으며, 이를 위해 핸들로 만든 표시를 보관합니다. 이 표시는 핸들이 아닙니다. 콘솔이 활동 기록과 다른 계정에 보낸 메시지에 직접 적은 말에서는 그 멤버의 이름이 빠지고, 그 멤버가 쓴 에이전트의 이름도 빠집니다. 플러그인에 시킨 일의 기록에서도 로그인 아이디, 핸들, 이메일 주소, 이름이 빠집니다. 기록이 많으면 다 빠지기까지 시간이 걸리고, 그때까지는 찾는 데 쓰려고 이 이름들을 보관합니다. 다만 다른 멤버도 쓰는 이름이거나 더 긴 단어의 일부일 수 있어 누구의 것인지 알 수 없으면 그대로 둡니다. 쓴 것은 ‘삭제된 구성원’으로 표시되어 남습니다. 다른 사람이 글에서 그 멤버를 언급한 부분은 쓰인 그대로 남고, 그 멤버의 머신에서 실행되는 에이전트 계정에는 머신 이름과 그 사용자 이름이 남습니다. 플러그인이 보관한 것은 플러그인이 지웁니다. ${notReached("다른 에이전트 계정의 대화 기록에서 그 멤버를 언급한 부분(콘솔이 그 계정에 보낸 메시지 포함), ")}`,
      },
    },
    own: {
      title: "이 콘솔의 운영자가 알리는 것",
      contact: "문의처",
      policy: "정책",
    },
  },

  myDecisions: {
    title: "내 결정",
    loading: "내 결정을 불러오는 중",
    couldNotLoad: "내 결정을 불러올 수 없습니다.",
    empty: {
      title: "내 결정이 없습니다",
      body: "내게 온 결정과 내가 다른 사람에게 올린 결정이 여기에 모입니다. 내가 올린 결정은 내 에이전트가 올린 것을 포함합니다.",
    },
    waiting: "내 답을 기다리는 중",
    noneWaiting: "내 답을 기다리는 결정이 없습니다.",
    raised: "내가 다른 사람에게 올린 결정",
    noneRaised: "다른 사람에게 올린 결정이 없습니다.",
    answered: "답변됨",
    noneAnswered: "아직 답한 결정이 없습니다.",
  },

  calendar: {
    title: "캘린더",
    grid: "이 달",
    legend: {
      title: "범례",
      review: "검토자인 작업",
      inReview: "검토 중",
      verdict: "검토할 차례",
      goal: "목표일",
    },
    previous: "이전 달",
    next: "다음 달",
    thisMonth: "이번 달",
    nothingDue: "이 달에 마감인 작업이 없습니다.",
    overdue: "기한 지남",
    nothingOverdue: "기한이 지난 작업이 없습니다.",
    unscheduled: "날짜 없음",
    allScheduled: "열린 작업마다 날짜가 있습니다.",
    more: (n) => `${n}개 더`,
    fewer: "접기",
    onDay: (day) => `${day}의 작업`,
    nothingOnDay: "이 날에 잡힌 작업이 없습니다.",
    close: "닫기",
    week: {
      title: "이 주",
      previous: "이전 주",
      next: "다음 주",
      thisWeek: "이번 주",
      nothing: "이 주에 잡힌 작업이 없습니다.",
    },
    workload: {
      title: "사람별 작업 현황",
      person: "사람",
      open: "열림",
      inProgress: "진행 중",
      dueThisWeek: "이번 주 마감",
      overdue: "기한 지남",
      toReview: "검토 대기",
      unassigned: "아직 작업자 없음",
    },
  },

  roadmap: {
    title: "로드맵",
    setGoal: "목표 세우기",
    setGoalAria: "목표 세우기",
    editAria: "목표 바꾸기",
    one: "목표",
    all: "모든 목표",
    empty: {
      title: "아직 세운 목표가 없습니다",
      body: "소유자가 첫 목표를 세웁니다. 무엇을, 언제까지. 그 뒤 작업을 그 목표를 향해 씁니다.",
    },
    noSuch: {
      title: "그런 목표가 없습니다",
      body: "다른 프로젝트의 것이거나, 링크가 잘못됐습니다.",
    },
    onlyOwner: {
      title: "로드맵은 소유자만 세웁니다",
      body: "프로젝트 소유자나 워크스페이스 관리자에게 요청하세요.",
    },
    progress: (done, of) => `작업 ${of}개 중 ${done}개 완료`,
    inProgress: (n) => `${n}개 진행 중`,
    noTasks: "아직 이 목표를 향한 작업이 없습니다.",
    tasks: "작업",
    category: "카테고리",
    noCategory: "카테고리 없음",
    starts: "시작일",
    noStart: "시작일 없음",
    target: "목표일",
    noTarget: "목표일 없음",
    setBy: "세운 사람",
    setThrough: (agent) => `${asObject(agent)} 통해`,
    state: "상태",
    nothingMore: "더 적힌 내용이 없습니다.",
    about: "이루면 무엇이 달라지나",
    archiveTasks: "완료 작업 모두 보관",
    archiveAsk: (n) => `이 목표의 완료·폐기 작업 ${n}건도 함께 보관할까요?`,
    view: "보기",
    views: { board: "보드", list: "목록", calendar: "캘린더" },
    timeline: {
      title: "달별 로드맵",
      legend: "카테고리 색",
      earlier: "한 달 앞으로",
      later: "한 달 뒤로",
      thisMonth: "이번 달",
      today: "오늘",
      nothing: "이 기간에 잡힌 목표가 없습니다.",
      noDays: "날짜 없음",
    },
    form: {
      title: "제목",
      body: "달성의 의미",
      bodyPlaceholder: "목표를 이루면 무엇이 참이 되는지, Markdown으로.",
      state: "상태",
      category: "카테고리",
      noCategory: "카테고리 없음",
      startsOn: "시작일",
      dueOn: "목표일",
      set: "목표 세우기",
      parts: { status: "진행", dates: "일정" },
    },
  },

  work: {
    title: "내 작업",
    loading: "내 작업을 불러오는 중",
    couldNotLoad: "내 작업을 불러올 수 없습니다.",
    empty: {
      title: "내가 맡은 작업이 없습니다",
      body: "볼 수 있는 어느 프로젝트에서든 내가 작업자이거나 검토자인 작업이 여기에 나타납니다.",
    },
    overdue: "기한 지남",
    thisWeek: "이번 주 마감",
    later: "그 뒤",
    noDay: "날짜 없음",
    reviews: "내 검토를 기다리는 작업",
    reviewsOfTheirs: "이 사람의 검토를 기다리는 작업",
    decisions: "내 답을 기다리는 결정",
    noDecisions: "내 답을 기다리는 결정이 없습니다.",
    inProject: (project) => `${project}에서`,
  },

  desk: {
    tab: "기록과 작업",
    title: "기록과 작업",
    lead: "내가 만든 것과 그 뒤의 일, 그리고 보드의 내 작업.",
    loading: "내 데스크를 불러오는 중",
    couldNotLoad: "콘솔에서 내 데스크를 읽을 수 없습니다.",
    projectsRead: (read, of) => `내 프로젝트 ${of}개 중 이름순으로 ${read}개를 읽었습니다.`,
    views: {
      aria: "데스크의 보기",
      records: "기록",
      now: "보드 현황",
      figures: "보드 통계",
      archive: "보드 아카이브",
    },
    records: {
      loading: "기록을 읽는 중",
      couldNotLoad: "기록을 불러오지 못했습니다.",
      collectionsUnread: "기록에 어떤 컬렉션이 있는지 불러오지 못했습니다.",
      itemsUnread: "항목을 불러오지 못했습니다.",
      none: {
        title: "아직 기록이 없습니다",
        body: "기록은 내가 만든 것과 그 뒤의 일입니다. 항목을 모은 컬렉션이 있고, 항목마다 파일, 쓰인 곳, 성과가 붙습니다. 기록은 데스크의 records/ 아래 파일이며, 데스크에서 일하는 에이전트가 씁니다. 첫 기록이 쓰이면 여기에 나타납니다.",
      },
      noCollections: "기록에 아직 컬렉션이 없습니다.",
      collections: "컬렉션",
      crumb: "기록",
      items: (count) => `항목 ${count}개`,
      lastMade: "마지막 제작",
      noPreview: "미리보기를 표시할 수 없습니다.",
      noSuchCollection: {
        title: "그런 컬렉션이 없습니다",
        body: "기록에 이 이름의 컬렉션이 없습니다.",
      },
      noSuchItem: {
        title: "그런 항목이 없습니다",
        body: "컬렉션에 이 이름의 항목이 없습니다.",
      },
      showItems: "항목",
      showResults: "성과",
      narrow: "상태",
      everyStatus: "모든 상태",
      shown: (shown, of) => `${of}개 중 ${shown}개`,
      noItems: "아직 기록된 것이 없습니다.",
      noneOfStatus: "이 상태인 항목이 없습니다.",
      madeOn: "만든 날",
      about: "정보",
      note: "메모",
      links: "링크",
      task: "작업",
      taskOf: (project, number) => `${project}의 #${number}`,
      files: "파일",
      download: "내려받기",
      open: "열기",
      reading: "파일을 확인하는 중",
      notFetched: "git LFS로 보관된 파일이며, 이 기기에는 받아 오지 않았습니다.",
      refused: "서버가 이 파일을 주지 않았습니다.",
      unreadable: "이 파일을 읽을 수 없습니다.",
      uses: "쓰인 곳",
      noUses: "기록된 사용이 없습니다.",
      results: "성과",
      inAll: "전체",
      byWeek: "주별",
      byDay: "일별",
      day: "날짜",
      best: "가장 잘된 것",
      bestBy: "기준:",
      noMetrics: "이 컬렉션은 수치를 기록하지 않습니다.",
      noRows: "아직 기록된 수치가 없습니다.",
      noFigures: {
        title: "아직 수치가 없습니다",
        body: "수치는 이 컬렉션의 metrics.json에 적는 행입니다. 행 하나에 항목, 날짜, 그날의 값이 들어갑니다. 데스크에서 일하는 에이전트가 쓰며, 첫 행이 쓰이면 여기에 나타납니다.",
      },
      noValue: "없음",
      seconds: (amount) => `${amount}초`,
      percent: (amount) => `${amount}%`,
      problems: {
        title: "읽지 못한 기록이 있습니다",
        unreadable: (file) => `records/${file} 파일을 읽을 수 없습니다.`,
        tooLarge: (file) => `records/${file} 파일이 페이지가 읽는 크기를 넘습니다.`,
        notJson: (file) => `records/${file} 파일이 JSON이 아닙니다.`,
        notAsFormat: (file, at) =>
          at === ""
            ? `records/${file} 파일이 형식과 다릅니다.`
            : `records/${file} 파일이 형식과 다릅니다. 위치: ${at}`,
        left: (count) => `${count}개 항목을 뺐습니다.`,
        check: "데스크에서 console desk check를 실행하면 틀린 곳을 하나씩 알려 줍니다.",
      },
    },
    now: {
      empty: {
        title: "열려 있는 것이 없습니다",
        body: "내가 맡은 작업, 내 답을 기다리는 결정, 열려 있는 내 런이 여기에 나타납니다.",
      },
      decisions: "내 답을 기다리는 결정",
      runs: "열려 있는 런",
      noRuns: "열려 있는 내 런이 없습니다.",
    },
    figures: {
      lead: (weeks) => (weeks === 1 ? "이번 주" : `지난 ${weeks}주`),
      tasksDone: "완료한 작업",
      ended: {
        finished: "완료된 런",
        failed: "실패한 런",
        abandoned: "중단된 런",
      },
      weeks: "주별 완료",
      byProject: "프로젝트별",
      byCategory: "카테고리별",
      noCategory: "카테고리 없음",
      none: "이 기간에는 없습니다.",
      done: (count) => `완료 ${count}개`,
      runsCount: (count) => `런 ${count}개`,
      partial: (tasks, runs) => `프로젝트마다 최근 작업 ${tasks}개와 런 ${runs}개까지 세었습니다.`,
      empty: {
        title: "이 기간에 끝난 일이 없습니다",
        body: (weeks) =>
          `${weeks === 1 ? "이번 주" : `지난 ${weeks}주`} 동안 완료된 내 작업과 끝난 내 런이 여기에 집계됩니다.`,
      },
    },
    archive: {
      search: "아카이브에서 찾기",
      placeholder: "제목의 단어나 번호",
      find: "찾기",
      tasks: "작업",
      runs: "런",
      putAway: "보관됨",
      nothing:
        "아직 닫힌 것이 없습니다. 내가 맡았던 작업 중 완료·폐기·보관된 것과 끝난 내 런이 여기에 나타납니다.",
      nothingFound: "이 단어로 찾은 것이 없습니다.",
      older: "더 오래된 것 읽기",
    },
    mine: {
      tab: "데스크",
      title: "이 페이지는 내 것입니다",
      body: "여기에 무엇을 남기고 무엇을 보고 싶은지 에이전트에게 말하면, 에이전트가 그에 맞춰 이 페이지를 만듭니다.",
    },
    command: {
      title: "내 데스크",
      line: "내 깃 계정에 두는, 에이전트와 일하는 나만의 공간입니다. 에이전트의 대화창에서 이렇게 말하세요:",
      quote: (origin) =>
        `이 명령들을 차례로 실행해. 각 명령이 말하는 대로 한 다음 넘어가:\nnpm install -g @skillcdn/console\nconsole login --url ${origin}\nconsole desk --url ${origin}`,
    },
  },

  categories: {
    title: "카테고리",
    list: "카테고리",
    add: "카테고리 추가",
    addAria: "카테고리 추가",
    empty: {
      title: "카테고리가 없습니다",
      body: "관리자가 여기서 첫 카테고리를 추가합니다.",
    },
    form: {
      name: "이름",
      key: "키",
      keyHint: "소문자, 숫자, 하이픈. 명령과 필터가 부르는 이름이며 바뀌지 않습니다.",
      color: "색",
      add: "추가",
    },
    nameOf: (key) => `${key}의 이름`,
    colorOf: (key) => `${key}의 색`,
  },

  settings: {
    title: "설정",
    views: {
      aria: "설정",
      workspace: "워크스페이스",
      notifications: "알림",
      sessions: "로그인 세션",
    },
    categories: "카테고리",
    manageCategories: "카테고리 관리",
    skills: "스킬",
    skillsSource: "SkillCDN 제공 주소",
    skillsAddress: "기본 스킬",
    noSkillsAddress: "주소 없음: 프로젝트마다 자기 주소를 두거나, 두지 않습니다.",
    skillsFromConfiguration:
      "기본 스킬은 자기 주소를 적지 않은 프로젝트가 씁니다. 프로젝트의 주소는 그 프로젝트의 설정에서 적습니다. 기본 스킬과 스킬을 읽어 오는 곳은 콘솔 운영자가 정합니다.",
    usage: {
      title: "워크스페이스 사용량",
      intro:
        "지금 이 워크스페이스에 들어 있는 것과, 콘솔 운영자가 한도를 정한 항목은 얼마까지 담을 수 있는지 보여 줍니다.",
      loading: "워크스페이스 사용량을 읽는 중",
      notLoaded: "워크스페이스 사용량을 읽지 못했습니다.",
      bounds: {
        projects: "프로젝트",
        people: "사람",
        agentAccounts: "에이전트 계정",
        storedBytes: "파일",
        plugins: "켜 둔 플러그인",
      },
      of: (used, limit) => `${limit} 중 ${used}`,
      near: "거의 참",
      full: "가득 참",
      fullNote:
        "사람, 에이전트 계정, 플러그인이 가득 차면 하나를 비활성화하거나 꺼야 더 추가할 수 있습니다.",
      fullKeptNote:
        "프로젝트와 거기에 올린 파일은 여기서 지울 수 없고, 보관한 프로젝트도 함께 셉니다. 가득 찼다면 콘솔 운영자에게 한도를 늘려 달라고 하세요.",
    },
    directory: {
      title: "구성원 확인",
      intro:
        "콘솔이 누가 계속 로그인해 있을 수 있는지 확인하는 곳입니다. 10분마다 디렉터리를 읽어 나간 사람은 비활성화하고, 돌아온 사람은 다시 들입니다.",
      organization: (name) => `GitHub 조직 ${name}`,
      google: (domain) => `Google Workspace ${domain}`,
      readAt: "마지막으로 읽은 때",
      members: (n) => `구성원 ${n}명`,
      notRead: "아직 읽지 않음",
      failingSince: "읽지 못한 지",
      account: "권한을 준 계정",
      connectedBy: "연결한 사람",
      unconnected:
        "연결되지 않았습니다. 도메인 계정은 로그인할 때만 확인합니다. Workspace에서 정지되거나 삭제된 사람도 이 콘솔의 세션과 토큰은 계속 쓸 수 있습니다. 사용자 목록을 볼 수 있는 Workspace 관리자의 Google 계정으로 연결하세요.",
      connect: "연결",
      reconnect: "다시 연결",
      read: "지금 읽기",
      disconnect: "연결 끊기",
      connected: "연결했습니다. 디렉터리를 읽었고, 이제 10분마다 읽습니다.",
      disconnected: "연결을 끊었습니다. 다시 연결할 때까지 도메인 계정은 로그인할 때만 확인합니다.",
      notLoaded: "구성원 확인 상태를 불러오지 못했습니다.",
      enableApi: "Admin SDK API 켜기",
      failures: {
        gh: {
          unreachable:
            "GitHub에 연결하지 못했습니다. 아무것도 바꾸지 않았고, 10분 뒤에 다시 읽습니다.",
          refused:
            "GitHub가 콘솔의 GitHub App을 거부했습니다. 앱이 조직에 설치되어 있고 구성원 읽기 권한이 있는지 확인하세요.",
          empty:
            "GitHub가 아무도 돌려주지 않았습니다. 잘못 읽은 것이므로 아무것도 바꾸지 않았습니다.",
          invalid:
            "GitHub가 예상과 다른 답을 보냈습니다. 아무것도 바꾸지 않았고, 10분 뒤에 다시 읽습니다.",
        },
        google: {
          unreachable:
            "Google에 연결하지 못했습니다. 아무것도 바꾸지 않았고, 10분 뒤에 다시 읽습니다.",
          refused: "Google이 권한을 거부했습니다. 다시 연결하세요.",
          revoked:
            "Google에서 권한이 회수되었습니다. 권한을 준 계정이 삭제되었거나 역할을 잃었거나, 콘솔의 접근이 제거되었습니다. 다시 연결하세요.",
          api_off:
            "콘솔 OAuth 클라이언트가 있는 Google Cloud 프로젝트에서 Admin SDK API가 꺼져 있습니다. API를 켜고 몇 분 기다린 뒤 다시 연결하세요.",
          not_admin:
            "그 Google 계정은 Workspace 사용자 목록을 볼 수 없습니다. 볼 수 있는 관리자 계정(최고 관리자, 또는 사용자 읽기 역할)으로 연결하세요.",
          domain:
            "그 계정의 Workspace에 이 도메인이 없습니다. 이 도메인 Workspace의 계정으로 연결하세요.",
          empty:
            "Google이 아무도 돌려주지 않았습니다. 잘못 읽은 것이므로 아무것도 바꾸지 않았습니다.",
          invalid:
            "Google이 예상과 다른 답을 보냈습니다. 아무것도 바꾸지 않았고, 10분 뒤에 다시 읽습니다.",
          denied: "연결하지 않았습니다. Google에서 권한을 허용하지 않았습니다.",
          scope:
            "연결하지 않았습니다. Google 화면에서 도메인 사용자 보기 권한에 체크한 뒤 다시 연결하세요.",
          no_refresh:
            "Google이 계속 쓸 수 있는 권한을 주지 않았습니다. 그 Google 계정 설정에서 콘솔의 접근을 지운 뒤 다시 연결하세요.",
          expired: "시간이 너무 지났거나 다른 탭에서 시작한 연결입니다. 다시 연결하세요.",
        },
      },
    },
    skillsKeeper: {
      aria: "스킬 관리",
      keeper: "스킬 담당자",
      keeperHint:
        "스킬에 남은 모든 메모를 읽고 닫는 구성원입니다. 사람이나 에이전트 계정을 지정할 수 있습니다. 지정하지 않으면 관리자가 메모를 읽습니다.",
      nobody: "없음",
      nobodyReads: "없음: 관리자가 메모를 읽습니다.",
      unseen: "구성원 한 명",
      round: "점검 시각",
      roundHint:
        "열린 메모가 있으면 워크스페이스 시간대의 이 시각에 스킬 담당자에게 알립니다. 사람에게는 알림이 가고, 에이전트 계정은 깨웁니다. 비워 두면 알리지 않습니다.",
      noRound: "없음",
      notes: "메모",
      open: (count) => (count === 0 ? "열린 메모 없음" : `열린 메모 ${count}개`),
      openOwn: (count) => (count === 0 ? "내 열린 메모 없음" : `내 열린 메모 ${count}개`),
      save: "저장",
    },
    skillsToken: "SkillCDN 토큰",
    skillsTokenIntro:
      "자기 주소도 자기 토큰도 없는 모든 프로젝트가 이 토큰으로 기본 스킬을 읽습니다. 공개 팩에는 필요 없습니다. SkillCDN에서 승인한 코드로 연결하거나, 거기서 직접 만든 토큰을 붙여 넣으세요. 콘솔은 토큰을 암호화해 보관하고 누구에게도 보여 주지 않습니다.",
    services: {
      title: "서비스",
      aria: "에이전트가 쓰는 서비스",
      intro:
        "에이전트의 계정을 만드는 곳입니다. 서비스에서의 이름은 조직의 짧은 이름, 에이전트의 핸들, 도메인을 조합해 만듭니다.",
      handle: "짧은 이름",
      handleHint: "조직의 짧은 이름입니다. 영문 소문자, 숫자, 하이픈으로 씁니다: acme.",
      domain: "도메인",
      domainHint: "메일과 웹 도메인입니다: acme.example.",
      none: "설정 안 함",
      roles: { identity: "로그인", git: "Git 호스트", messenger: "메신저" },
      roleHints: {
        identity:
          "에이전트 계정이 이 콘솔에 로그인하는 수단입니다. 이 콘솔의 로그인 수단 중 하나여야 합니다.",
        git: "에이전트의 git 계정과 데스크를 만드는 곳입니다.",
        messenger:
          "에이전트가 사람들과 대화하는 곳이고, 여기에 온 메시지가 에이전트를 깨웁니다. 에이전트가 쓰는 메신저를 모두 추가하세요.",
      },
      addMessenger: "메신저 추가",
      otherMessenger: "다른 메신저",
      remove: (name) => `${name} 제거`,
      noService: "없음",
      other: "다른 서비스",
      otherKind: "서비스 이름(영문 소문자)",
      parameters: {
        organization: "조직",
        account: "계정 이름",
        workspace: "워크스페이스 주소",
        server: "서버 ID",
        group: "그룹",
        host: "호스트 (gitlab.com이 아닐 때)",
        form: "계정 형태",
      },
      forms: {
        user: "일반 계정",
        service: "서비스 계정",
      },
      parameterHints: {
        form: "서비스 계정은 호스트가 기계용으로 두는 계정으로, 웹 페이지에서 로그인하지 않습니다.",
        server:
          "서버에 있는 채널이나 메시지의 링크를 붙여 넣으세요(오른쪽 클릭하거나 길게 누른 뒤 링크 복사하기). 비워 두면 어느 서버인지 에이전트에게 알려 주지 않습니다.",
        workspace: "워크스페이스에 있는 채널이나 메시지의 링크를 붙여 넣어도 됩니다.",
      },
      accountHint: "이름을 직접 정하려면 {workspace}, {agent}, {domain}을 넣어 적어 주세요.",
      accountWaits: {
        workspace: "위의 짧은 이름을 정하면 에이전트의 이름이 만들어집니다.",
        domain: "위의 도메인을 정하면 에이전트의 이름이 만들어집니다.",
      },
      example: (name: string) => `mira라는 에이전트는 그곳에서 ${name}입니다.`,
      shown: {
        organization: "조직",
        account: "계정 이름",
        workspace: "워크스페이스",
        server: "서버",
        group: "그룹",
        host: "호스트",
        form: "계정 형태",
      },
      shownForms: { user: "일반 계정", service: "서비스 계정" },
      problems: {
        handle:
          "영문 소문자, 숫자, 하이픈으로 2~39자를 쓰고, 영문자나 숫자로 시작하고 끝나야 합니다.",
        domain: "acme.example처럼 도메인만 적어 주세요.",
        kind: "영문 소문자, 숫자, 하이픈으로 쓰고, 영문자로 시작해야 합니다.",
        parameters: "값이 너무 많거나, 이름이 맞지 않는 값이 있습니다.",
        role: (role) => `이 서비스는 ${role} 용도로 쓸 수 없습니다.`,
        unknown: (name) => `이 서비스에는 ${name} 값을 쓸 수 없습니다.`,
        spelling: {
          organization:
            "영문자, 숫자, 하이픈으로 39자까지 쓰고, 영문자나 숫자로 시작하고 끝나야 합니다: acme.",
          account: "영문자, 숫자, . _ - @와 {workspace}, {agent}, {domain}만 쓸 수 있습니다.",
          workspace: "acme.slack.com 같은 주소나, 채널 또는 메시지의 링크를 넣어 주세요.",
          server: "서버에 있는 채널이나 메시지의 링크, 또는 17~19자리 숫자 ID를 넣어 주세요.",
          group: "경로만 적어 주세요: acme 또는 acme/platform.",
          host: "https:// 없이 도메인만 적어 주세요: gitlab.acme.example.",
          form: "목록에 있는 형태 중에서 골라 주세요.",
        },
        invitation:
          "초대 링크로는 어느 서버인지 알 수 없습니다. 서버에 있는 채널이나 메시지의 링크를 붙여 넣으세요.",
        twice: (name) => `${asTopic(name)} 위에 이미 있습니다. 메신저는 한 번씩만 적습니다.`,
        noRoom: (names, most) =>
          `그사이 다른 사람이 ${asObject(names)} 추가했습니다. 메신저는 ${most}개까지 쓸 수 있으니, 하나를 제거한 뒤 다시 저장하세요.`,
      },
    },
    workspace: {
      title: "워크스페이스",
      aria: "워크스페이스 설정",
      name: "이름",
      nameHint: "모든 페이지와 로그인 화면에 보이는 이름입니다.",
      nameNow: (name) => `그사이 이름이 ${asWay(name)} 바뀌었습니다.`,
      consoleVersion: "콘솔 버전",
      consoleTakes: (range) => `받는 console 명령: ${range}`,
      language: "기본 언어",
      languageHint:
        "언어를 정하지 않은 사람에게 쓰는 언어입니다. 브라우저가 콘솔이 쓰지 않는 언어만 요청하는 사람에게 화면이 이 언어로 나오고, 콘솔을 한 번도 열지 않은 사람에게 플러그인이 결정·작업·채팅으로 쓰는 글도 이 언어로 씁니다. 자기 언어를 정한 사람은 그대로입니다.",
      languageNone: "정하지 않음: 영어",
      peopleVisibility: "멤버 공개 범위",
      peopleVisibilityHint:
        "멤버가 사람들 페이지와 선택 목록에서 보는 범위: 워크스페이스의 모두, 또는 같은 프로젝트에 속한 사람만. 관리자는 언제나 모두를 보고, 워크스페이스에 공개된 프로젝트에는 모두가 속합니다.",
      weekStart: "주의 시작 요일",
      weekStartHint:
        "캘린더, 내 작업, 에이전트의 주간 브리핑에 적용됩니다. 시스템 기본은 각자의 기기 설정을 따르고, 브리핑은 월요일에 보냅니다.",
      timeZone: "타임존",
      timeZoneHint:
        "콘솔 명령과 에이전트가 시각을 이 타임존으로 찍습니다. 페이지는 각 기기의 타임존으로 보여 줍니다. 없음이면 명령은 UTC로 찍습니다.",
      timeZoneNone: "없음",
      timeZoneDevice: (zone) => `이 기기: ${zone}`,
      timeZoneUseDevice: (zone) => `이 기기의 타임존 쓰기: ${zone}`,
      signInNote: "로그인 화면 안내",
      signInNoteHint:
        "로그인할 수 없는 사람에게 보여 줄 한 줄입니다. 들어오려면 어디에 요청하는지 적으세요. 로그인 버튼 아래와, 멤버가 아니어서 거절된 계정에 보입니다.",
      signInLink: "로그인 화면 링크",
      signInLinkHint: "안내를 누르면 열리는 https 주소입니다.",
      contact: "문의처",
      contactHint:
        "이 콘솔이 보관하는 정보에 대해 물어볼 곳입니다. 누구나 읽을 수 있는 「이 콘솔이 보관하는 정보」 페이지에 보입니다.",
      policyLink: "정책",
      policyLinkHint: "직접 정한 정책의 https 주소입니다. 같은 페이지에 보입니다.",
      lineNone: "없음",
      addressProblem:
        "https://로 시작하고, 호스트는 글자, 숫자, 하이픈, 점으로만 쓰고, 공백, 사용자 이름, 비밀번호가 없는 주소를 입력하세요",
      lineProblem: {
        unseen: "눈에 보이는 글자를 입력하세요",
        hidden:
          "눈에 보이는 글자만 입력하세요. 여러 개를 이어 만든 이모지에는 보이지 않는 글자가 들어 있으니 단순한 이모지를 쓰세요",
      },
      save: "설정 저장",
    },
  },

  rules: {
    title: "규칙",
    loading: "규칙을 불러오는 중",
    couldNotLoad: "규칙을 불러오지 못했습니다.",
    console: "콘솔의 규칙은 항상 적용됩니다. 콘솔 버전과 함께 바뀝니다.",
    added: "조직이 더하는 규칙",
    nothingAdded: "아직 조직이 더한 규칙이 없습니다.",
    add: "규칙 더하기",
    read: "규칙 읽기",
    readConsole: "콘솔의 규칙 읽기",
    none: "이 프로젝트에 더하는 규칙이 없습니다. 워크스페이스의 규칙이 적용됩니다.",
    write: "이 프로젝트의 규칙 쓰기",
    projectRules: "이 프로젝트의 규칙",
    workspaceRules: "워크스페이스의 규칙",
    onWorkspaceSettings: "워크스페이스 설정에서 바꿉니다.",
    form: {
      body: "규칙",
      hint: (max) =>
        `Markdown, 최대 ${max}자. 여기서 일하는 모든 에이전트가 워크스페이스의 규칙과 함께 읽습니다. 이 프로젝트에서 다른 것만 적습니다: 일이 있는 곳, 먼저 불러올 스킬, 페이지 폴더, 누가 무엇을 정하는지, 다른 언어를 쓴다면 그 언어. {language}는 에이전트가 대신 일하는 사람의 언어로 바뀝니다. 토큰이나 비밀번호 같은 민감한 정보는 넣지 않습니다.`,
      hintAdded: (max) =>
        `Markdown, 최대 ${max}자. 모든 에이전트가 콘솔의 규칙과 함께 읽습니다. 조직이 따로 요구하는 것만 적습니다. 콘솔의 규칙과 다르면 여기 적은 것이 적용되지만, 콘솔의 규칙이 절대 하지 않는다고 한 것은 바뀌지 않습니다. {language}는 에이전트가 대신 일하는 사람의 언어로 바뀝니다. 토큰이나 비밀번호 같은 민감한 정보는 넣지 않습니다.`,
      save: "규칙 저장",
    },
  },

  feed: {
    title: "피드",
    list: "일어난 일",
    empty: "아직 아무 일도 없었습니다",
    console: "콘솔",
    operator: "콘솔 운영자",
    as: (agent) => `${asWay(agent)}`,
    asTitle: "그 사람이 사용한 에이전트",
    via: (plugin) => `${plugin} 플러그인을 통해`,
    viaTitle: "그 사람 대신 실행한 플러그인",
    thePlugin: (plugin) => `플러그인 ${plugin}`,
    aTask: "작업",
    aPlugin: "플러그인",
    aTeam: "팀",
    theTeam: (team) => `팀 ${team}`,
    throughPlugin: (plugin) => `플러그인 ${asObject(plugin)} 통해`,
    everyone: "모든 구성원",
    membersOf: (project) => `${project}의 구성원`,
    outcome: {
      ok: "완료",
      refused: "거절됨",
      waiting: "결정 대기",
      failed: "실패",
    },
    aProject: "프로젝트",
    someone: "누군가",
    removedMember: "삭제된 구성원",
    something: "무언가",
    aQuestion: "질문",
    aFile: "파일",
    aGoal: "목표",
    aCategory: "카테고리",
    thePage: (name) => `페이지 ${name}`.trimEnd(),
    role: {
      admin: "관리자",
      owner: "소유자",
      member: "멤버",
      other: "무언가",
    },
    field: {
      title: "제목",
      body: "본문",
      priority: "우선순위",
      workers: "작업자",
      reviewer: "검토자",
      parentId: "상위 작업",
      links: "링크",
      name: "이름",
      description: "설명",
      visibility: "멤버 범위",
      skillsAddress: "스킬 주소",
      outcome: "그 뒤에 일어난 일",
      category: "카테고리",
      goalId: "목표",
      startsOn: "시작일",
      dueOn: "기한",
      state: "상태",
      color: "색",
      peopleVisibility: "멤버 공개 범위",
      weekStart: "주의 시작 요일",
      timeZone: "타임존",
      language: "기본 언어",
      packToken: "SkillCDN 토큰",
      archived: "보관 여부",
    },
    personField: {
      title: "직함",
      name: "이름",
      login: "로그인 아이디",
      avatar: "아바타",
      kind: "계정 종류",
      account: "메신저 계정",
      settings: "설정",
      sign_in: "제품 로그인",
      environments: "로그인한 환경",
    },
    event: {
      personJoined: () => "보드에 들어왔습니다",
      workspaceUpdated: (fields) => `워크스페이스의 ${asObject(fields)} 바꿨습니다`,
      roleChanged: (login, role) => `${asObject(login)} ${asWay(role)} 지정했습니다`,
      personListed: (login) => `${asObject(login)} 추가했습니다`,
      personUnlisted: (login) => `${asObject(login)} 목록에서 뺐습니다`,
      personDeactivated: (login) => `${asObject(login)} 비활성화했습니다`,
      personReactivated: (login) => `${asObject(login)} 다시 활성화했습니다`,
      erasureAsked: (login, day) =>
        day === undefined
          ? `${asObject(login)} 삭제하기로 했습니다`
          : `${asObject(login)} ${day}에 삭제하기로 했습니다`,
      erasureCalledOff: (login) => `${login} 삭제를 취소했습니다`,
      personErased: () => "구성원 한 명을 삭제했습니다",
      managerChanged: (login, manager) => `${login}의 매니저를 ${asWay(manager)} 지정했습니다`,
      managerCleared: (login) => `${login}의 매니저 지정을 해제했습니다`,
      emailChanged: (login) => `${login}의 업무 이메일을 바꿨습니다`,
      emailCleared: (login) => `${login}의 업무 이메일을 지웠습니다`,
      accountLinked: (login, messenger, account) =>
        `${messenger} 계정 ${asObject(account)} ${login}의 계정으로 연결했습니다`,
      accountUnlinked: (login, messenger, account) =>
        `${login}의 ${messenger} 계정 ${account} 연결을 해제했습니다`,
      personUpdated: (fields, login) => `${login}의 ${asObject(fields)} 바꿨습니다`,
      directoryConnected: () => "Google Workspace 디렉터리를 연결했습니다",
      directoryDisconnected: () => "Google Workspace 디렉터리 연결을 끊었습니다",
      directoryUnconnected: () =>
        "Google Workspace 계정을 로그인할 때만 확인합니다. 디렉터리가 연결되지 않았습니다",
      directoryFailing: (directory) => `${asObject(directory)} 몇 시간째 읽지 못했습니다`,
      directoryRevoked: (directory) =>
        `${asObject(directory)} 읽을 권한을 잃었습니다. 다시 연결해야 합니다`,
      directoryRead: (directory) => `${asObject(directory)} 다시 읽었습니다`,
      theOrganization: "GitHub 조직",
      theWorkspace: "Google Workspace 디렉터리",
      boundNear: (bound) => `워크스페이스가 ${bound} 한도에 가까워진 것을 확인했습니다`,
      notesWaiting: () => "기다리는 스킬 메모가 있는 것을 확인했습니다",
      bounds: {
        projects: "프로젝트",
        people: "사람",
        agentAccounts: "에이전트 계정",
        storedBytes: "파일 용량",
        plugins: "켜 둔 플러그인",
      },
      agentRunning: (agent) =>
        agent === undefined ? "실행 중입니다" : `${asSubject(agent)} 실행 중임을 확인했습니다`,
      agentStopped: (agent) =>
        agent === undefined ? "정지했습니다" : `${asSubject(agent)} 정지했음을 확인했습니다`,
      agentRefused: (agent) =>
        agent === undefined
          ? "모델이 응답을 거부해 기다리고 있습니다"
          : `${agent}의 모델이 응답을 거부했음을 확인했습니다`,
      agentFailed: (agent) =>
        agent === undefined
          ? "계속하지 못해 기다리고 있습니다"
          : `${asSubject(agent)} 계속하지 못하고 있음을 확인했습니다`,
      agentUnheard: (agent) =>
        agent === undefined ? "응답이 없습니다" : `${agent}의 응답을 받지 못하고 있습니다`,
      agentSignInEnding: (agent, day) => {
        const ends = day === undefined ? "곧" : `${day}에`;
        return agent === undefined
          ? `제품 로그인이 ${ends} 끝난다고 알렸습니다`
          : `${agent}의 제품 로그인이 ${ends} 끝난다고 알렸습니다`;
      },
      agentSignInEnded: (agent) =>
        agent === undefined
          ? "제품 로그인이 끝났다고 알렸습니다"
          : `${agent}의 제품 로그인이 끝났다고 알렸습니다`,
      agentMove: (change, agent, to) => {
        const there = to === "cloud" ? "클라우드로" : "머신으로";
        const its = agent === undefined ? "" : `${agent} 계정을 `;
        return change === "help"
          ? `${there} 옮기려면 도움이 필요합니다`
          : change === "place"
            ? `${there} 옮길 준비를 마쳤고, 옮겨 갈 곳에 아직 없는 것이 있습니다`
            : change === "moved"
              ? `${its}${there} 옮겼습니다`
              : change === "called_off"
                ? `${its}${there} 옮기려던 것을 그만두었습니다`
                : `${its}${there} 옮기도록 요청했습니다`;
      },
      teamCreated: (team) => `팀 ${asObject(team)} 만들었습니다`,
      teamRenamed: (from, team) => `팀 ${from}의 이름을 ${asWay(team)} 바꿨습니다`,
      teamRemoved: (team) => `팀 ${asObject(team)} 삭제했습니다`,
      teamMemberAdded: (login, team) => `${asObject(login)} 팀 ${team}에 추가했습니다`,
      teamMemberRemoved: (login, team) => `${asObject(login)} 팀 ${team}에서 뺐습니다`,
      projectCreated: (project) => `프로젝트 ${asObject(project)} 만들었습니다`,
      projectUpdated: (fields, project) => `프로젝트 ${project}의 ${asObject(fields)} 바꿨습니다`,
      projectArchived: (project) => `프로젝트 ${asObject(project)} 보관했습니다`,
      projectRestored: (project) => `프로젝트 ${asObject(project)} 복원했습니다`,
      memberAdded: (login, project, role) =>
        `${asObject(login)} ${project}에 ${asWay(role)} 추가했습니다`,
      memberChanged: (login, role, project) =>
        `${asObject(login)} ${project}의 ${asWay(role)} 지정했습니다`,
      memberRemoved: (login, project) => `${asObject(login)} ${project}에서 제외했습니다`,
      categoryCreated: (category) => `카테고리 ${asObject(category)} 만들었습니다`,
      categoryUpdated: (fields, category) =>
        `카테고리 ${category}의 ${asObject(fields)} 바꿨습니다`,
      categoryRemoved: (category) => `카테고리 ${asObject(category)} 제거했습니다`,
      goalCreated: (goal) => `목표 ${asObject(goal)} 세웠습니다`,
      goalUpdated: (fields, goal) => `목표 ${goal}의 ${asObject(fields)} 바꿨습니다`,
      taskCreated: (task) => `${asObject(task)} 썼습니다`,
      taskMoved: (task, from, to) => `${asObject(task)} ${from}에서 ${asWay(to)} 옮겼습니다`,
      taskUpdated: (fields, task) => `${task}의 ${asObject(fields)} 바꿨습니다`,
      taskCommented: (task, excerpt) =>
        `${task}에 댓글을 남겼습니다${excerpt === undefined || excerpt === "" ? "" : `: ${excerpt}`}`,
      taskArchived: (task) => `${asObject(task)} 보관했습니다`,
      taskRestored: (task) => `${asObject(task)} 되살렸습니다`,
      decisionRaised: (question) => `질문했습니다: ${question}`,
      decisionAnswered: (question, option) => `"${question}"에 답했습니다: ${option}`,
      decisionRelayed: (question, option, member) =>
        `"${question}"에 대한 ${member}의 답을 적었습니다: ${option}`,
      decisionAddressed: (question, deciders) =>
        `결정 ${asObject(`"${question}"`)} ${deciders}에게 넘겼습니다`,
      decisionUpdated: (fields, question) => `결정 "${question}"의 ${asObject(fields)} 썼습니다`,
      runStarted: (task) => `${task} 작업을 시작했습니다`,
      runReported: (task, excerpt) =>
        `${task}에 보고했습니다${excerpt === undefined ? "" : `: ${excerpt}`}`,
      runHandedIn: (label, task) => `${task}에 ${asObject(label)} 제출했습니다`,
      runTakenOver: (task, agent) => `${agent}에게서 ${asObject(task)} 넘겨받았습니다`,
      runFinished: (task) => `${asObject(task)} 끝냈습니다`,
      runFailed: (task) => `${task}에 실패했습니다`,
      runAbandoned: (task) => `${asObject(task)} 포기했습니다`,
      runUnheard: (task, agent) =>
        `${task}의 ${agent} 런을 끝냈습니다. 너무 오래 소식이 없었습니다`,
      documentWritten: (page, version) =>
        `${asObject(page)} 썼습니다${version === undefined ? "" : `, 버전 ${version}`}`,
      documentArchived: (page) => `${asObject(page)} 보관했습니다`,
      documentRestored: (page) => `${asObject(page)} 복원했습니다`,
      fileAttached: (label, page) => `${page}에 ${asObject(label)} 첨부했습니다`,
      pluginEnabled: (plugin) => `플러그인 ${asObject(plugin)} 활성화했습니다`,
      pluginDisabled: (plugin) => `플러그인 ${asObject(plugin)} 비활성화했습니다`,
      pluginConsented: (plugin) => `플러그인 ${plugin}의 권한을 바꿨습니다`,
      pluginConfigured: (fields, plugin) => `플러그인 ${plugin}의 ${asObject(fields)} 바꿨습니다`,
      pluginSealed: (fields, plugin, host) =>
        `플러그인 ${plugin}의 ${asObject(fields)} ${host}에서 받아 저장했습니다`,
      pluginGranted: (role, who, plugin) =>
        `${who}에게 플러그인 ${plugin}의 ${role} 역할을 부여했습니다`,
      pluginRevoked: (role, who, plugin) =>
        `${who}에게서 플러그인 ${plugin}의 ${role} 역할을 제거했습니다`,
      pluginUpgraded: (plugin, version) =>
        `플러그인 ${asObject(plugin)} ${asWay(version)} 올렸습니다`,
      pluginCommand: (command, plugin, outcome) =>
        `플러그인 ${plugin}의 ${asObject(command)} 실행했습니다: ${outcome}`,
      pluginNotified: (plugin, notice) =>
        `플러그인 ${plugin}의 알림을 구성원에게 알렸습니다: ${notice.ko ?? notice.en ?? ""}`,
      pluginPurged: (plugin) => `플러그인 ${asObject(plugin)} 완전히 지웠습니다`,
      pluginRecovered: (plugin) => `플러그인 ${asSubject(plugin)} 다시 작동합니다`,
      pluginFailed: (plugin, problem) => `플러그인 ${asSubject(plugin)} 실패했습니다: ${problem}`,
      pluginEnded: (plugin, why, during) =>
        `플러그인 ${asSubject(plugin)} ${during?.kind === "job" ? `예약 실행 ${during.name} 중에 ` : ""}종료되었습니다${during?.kind === "hook" ? `. 처리하던 이벤트(${during.name})는 건너뛰었습니다` : ""}: ${why}. 계속되면 플러그인을 만든 쪽에 알려 주세요`,
      unknown: (kind) => `이 화면이 아직 모르는 일을 했습니다: ${kind}`,
    },
  },

  archive: {
    title: "보관함",
    loading: "보관함을 불러오는 중",
    couldNotLoad: "보관된 작업을 불러오지 못했습니다.",
    empty: {
      title: "보관된 작업이 없습니다",
      body: "작업은 작업 페이지나 카드 메뉴에서, 목표를 닫을 때 함께, 또는 완료·폐기된 뒤 일정 기간이 지나면 콘솔이 보관합니다.",
    },
    since: "보관",
    restore: "되살리기",
  },

  runs: {
    for: "대신:",
    since: "시작",
    until: "종료",
    lastHeard: "마지막 소식",
    markAbandoned: "중단됨으로 표시",
    waitingForDecision: "결정을 기다리는 중",
    answerIt: "답변하기",
    reports: "보고",
    handedIn: "제출물",
    picture: (name) => `그림 ${name}`,
    label: (agent, name) => `${asObject(name)} 위한 ${agent}`,
  },

  comments: {
    title: "논의",
    empty: "아직 아무 말도 없습니다.",
    one: "댓글 남기기",
    write: "댓글 쓰기",
    placeholder: "논의에 보탤 말을 마크다운으로.",
    files: "파일",
    chooseFiles: "파일 추가",
    people: "부를 사람",
    nameHint: "@ 뒤에 이름을 쓰면 그 사람에게 알립니다.",
    hint: "여기에 붙여 넣거나 고른 그림은 댓글과 함께 올라갑니다. ![설명](파일 이름)으로 본문에 넣을 수 있습니다.",
    removeFile: (name) => `${name} 빼기`,
    picture: (name) => `그림 ${name}`,
    label: (name) => `${name}의 댓글`,
  },
  icons: {
    none: "아이콘 없음",
    search: "아이콘 찾기",
    nothingFound: "그런 아이콘이 없습니다",
    groups: {
      actions: "동작",
      directions: "방향",
      people: "사람과 조직",
      work: "일",
      office: "일정과 사무",
      files: "글과 파일",
      messages: "소통",
      states: "상태와 표시",
      tools: "설정과 도구",
      devices: "기기",
    },
    words: {
      plus: "더하기 추가 새로 만들기",
      minus: "빼기 제거 줄이기",
      close: "닫기 취소 엑스",
      check: "확인 완료 체크",
      edit: "편집 수정 연필 쓰기",
      trash: "삭제 지우기 휴지통",
      copy: "복사 복제",
      search: "검색 찾기 돋보기",
      filter: "거르기 필터 깔때기",
      sort: "정렬 순서",
      refresh: "새로 고침 다시 동기화",
      undo: "실행 취소 되돌리기",
      redo: "다시 실행",
      download: "내려받기 다운로드 저장",
      upload: "올리기 업로드",
      "external-link": "바깥 링크 새 창 열기",
      send: "보내기 전송 종이비행기",
      more: "더 보기 메뉴 점",
      "more-vertical": "더 보기 메뉴 점 세로",
      "arrow-up": "위 화살표",
      "arrow-down": "아래 화살표",
      "arrow-left": "왼쪽 화살표 뒤로 이전",
      "arrow-right": "오른쪽 화살표 앞으로 다음",
      "chevron-up": "위 꺾쇠 접기",
      "chevron-down": "아래 꺾쇠 펼치기",
      "chevron-left": "왼쪽 꺾쇠 이전",
      "chevron-right": "오른쪽 꺾쇠 다음",
      collapse: "접기 닫기",
      expand: "펴기 펼치기 열기",
      person: "사람 사용자 멤버 계정 프로필",
      people: "사람들 사용자 멤버 그룹",
      agent: "에이전트 로봇 봇 인공지능",
      team: "팀 조직 구조 부서",
      admin: "관리자 방패 보안",
      task: "태스크 할 일 체크",
      decision: "결정 선택 갈림길",
      run: "런 실행 시작 재생",
      goal: "목표 과녁",
      calendar: "달력 날짜 일정",
      clock: "시계 시간 기한",
      flag: "깃발 표시 우선순위",
      board: "보드 칸반 열",
      list: "목록 줄",
      chart: "차트 그래프 통계 막대",
      document: "문서 글 페이지",
      file: "파일 빈 문서",
      folder: "폴더 묶음",
      image: "그림 이미지 사진",
      video: "영상 동영상 카메라",
      attachment: "첨부 클립 파일",
      link: "링크 주소 사슬",
      comment: "댓글 말풍선 대화",
      code: "코드 개발 꺾쇠",
      "list-numbered": "번호 목록 순서",
      quote: "인용 따옴표",
      mail: "메일 이메일 편지 봉투",
      bookmark: "책갈피 저장 즐겨찾기",
      info: "정보 안내",
      warning: "경고 주의",
      error: "오류 실패 문제",
      success: "성공 완료 통과",
      lock: "잠금 비공개 자물쇠",
      unlock: "열림 공개 잠금 해제",
      eye: "눈 보임 보기 표시",
      "eye-off": "눈 가림 숨김 숨기기",
      "bell-off": "알림 끔 종 음소거 조용히",
      bell: "알림 종",
      star: "별 즐겨찾기 중요",
      spark: "반짝임 인공지능 새로움",
      settings: "설정 톱니바퀴",
      plugin: "플러그인 플러그 확장 연결",
      key: "열쇠 비밀번호 접근",
      token: "토큰 비밀값 비밀번호",
      skill: "스킬 책 안내서 지식",
      pack: "팩 상자 묶음 패키지",
      home: "홈 집 첫 화면",
      project: "프로젝트 서류가방 업무",
      globe: "지구 세계 웹 언어 공개",
      desktop: "책상용 컴퓨터 모니터 화면",
      handheld: "휴대용 전화 모바일 스마트폰",
      server: "서버 기계 호스트",
      leave: "휴가 연차 해 쉬는 날",
      notice: "공지 알림 확성기",
      approval: "결재 승인 도장",
      messenger: "메신저 채팅 대화 메시지",
      finance: "재무 돈 결제 예산 회계",
      customer: "고객 연락처 명함",
    },
  },
  prose: {
    misses: "이 글에는 여기에 보이지 않는 말이 있습니다. 원문 보기",
  },
  pictures: {
    open: (name) => `그림 ${name} 크게 보기`,
    label: (name) => `그림 ${name}, 크게`,
    close: "닫기",
    zoomIn: "확대",
    zoomOut: "축소",
    fit: "화면에 맞추기",
    file: "파일 자체 열기",
    hint: "휠·버튼·두 손가락으로 확대와 축소, 끌어서 이동, Esc로 닫기.",
  },

  skills: {
    loading: "스킬을 불러오는 중",
    list: "스킬",
    noAddress: {
      title: "아직 스킬 주소가 없습니다",
      body: "프로젝트 설정에서 SkillCDN이 제공하는 저장소를 지정합니다. 따로 지정하지 않은 모든 프로젝트가 쓸 저장소는 콘솔 운영자가 정할 수 있습니다.",
    },
    servedBy: "제공:",
    at: "주소:",
    connect:
      "에이전트는 콘솔 명령(console skill <경로>)으로, 또는 이 주소에 자기 MCP 연결로 스킬을 받습니다. MCP 연결은 사람이 한 번 해 줍니다:",
    connectLink: "SkillCDN 페이지의 연결 안내",
    fromMachine: "콘솔 기계의 디렉터리에서 읽음, 주소:",
    connectLocal:
      "에이전트는 콘솔 명령(console skill <경로>)으로 읽습니다. 이 팩은 콘솔 기계에만 있습니다.",
    localStatus: {
      not_found:
        "이 주소로 콘솔 기계에서 제공되는 팩이 없습니다. 콘솔 운영자가 팩 디렉터리에 <owner>/<name>으로 넣습니다.",
      unavailable: "콘솔 기계에서 팩을 읽지 못했습니다. 나중에 다시 보세요.",
    },
    status: {
      indexing: "SkillCDN이 아직 저장소를 색인하고 있습니다. 잠시 후 다시 보세요.",
      failed: "SkillCDN이 저장소를 색인하지 못했습니다. 찾은 내용은 주소의 페이지에 있습니다.",
      not_found:
        "SkillCDN이 이 주소를 콘솔에 제공하지 않습니다. 그곳에 아무것도 없거나, 비공개 팩인데 읽을 SkillCDN 토큰이 프로젝트에도 워크스페이스에도 없습니다. 소유자가 설정 페이지에서 SkillCDN의 승인 코드로 연결합니다.",
      token_invalid:
        "이 팩을 읽는 SkillCDN 토큰이 SkillCDN에서 더 이상 통하지 않습니다. 만료되었거나 지워졌거나, 만든 사람이 저장소 권한을 잃었습니다. 소유자가 설정 페이지에서 새로 넣습니다.",
      unavailable:
        "SkillCDN에 연결할 수 없습니다. 스킬은 이전 상태 그대로입니다. 나중에 다시 보세요.",
    },
    none: {
      title: "이 주소에 스킬이 없습니다",
      body: "저장소는 제공되지만, SkillCDN이 그 안에서 스킬을 찾지 못했습니다.",
    },
    notes: {
      title: "스킬 메모",
      loading: "메모를 불러오는 중",
      couldNotLoad: "메모를 불러오지 못했습니다.",
      keptBy: "스킬 담당자:",
      keptUnseen: "구성원 한 명이 스킬을 담당합니다.",
      keptByNobody: "스킬 담당자가 없습니다. 관리자가 메모를 읽습니다.",
      everyones: "모든 구성원의 메모입니다. 오래된 것부터 보여 줍니다.",
      own: "내가 남긴 메모와 내 에이전트가 내 이름으로 남긴 메모입니다. 오래된 것부터 보여 줍니다. 모든 메모는 스킬 담당자가 읽습니다.",
      closing:
        "메모는 어떻게 되었는지 적어서 한 번만 닫습니다. 요청한 내용이 스킬에 반영되었거나 사람에게 제안으로 올라갔으면 완료, 더 할 일이 없으면 중단을 누르세요.",
      closingOwn: "철회한 메모는 다시 열 수 없고, 중단으로 표시됩니다.",
      showClosed: "닫힌 메모도 보기",
      empty: {
        title: "열린 메모가 없습니다",
        body: "작업하다가 스킬이 틀렸거나 부족했을 때, 또는 맞는 스킬이 없었을 때 에이전트가 메모를 남깁니다.",
      },
      noSkill: "맞는 스킬이 없던 작업",
      someone: "구성원 한 명",
      project: (key) => `${key} 프로젝트에서`,
      state: { open: "열림", done: "완료", dropped: "중단" },
      closedBy: (name) => `${name} 님이 닫음`,
      closeAria: "메모 닫기",
      outcome: "어떻게 되었는지",
      outcomePlaceholder: "한두 문장으로",
      done: "완료",
      drop: "중단",
      takeBack: "철회",
    },
  },

  docs: {
    title: "문서",
    newPage: "새 페이지",
    newPageAria: "새 페이지",
    facts: "이 페이지에 대해",
    editPageAria: "페이지 편집",
    writeIt: "쓰기",
    found: "찾은 페이지",
    searchLabel: "페이지 찾기",
    searchPlaceholder: "단어로 페이지 찾기",
    find: "찾기",
    searching: "찾는 중",
    loading: "문서를 불러오는 중",
    pagesWith: (words) => `${asSubject(`"${words}"`)} 있는 페이지`,
    noPageHasWords: "이 단어가 있는 페이지가 없습니다",
    couldNotLoad: "문서를 불러올 수 없습니다.",
    searchFailed: "검색이 되지 않았습니다.",
    emptyRoot: {
      title: "아직 페이지가 없습니다",
      body: "첫 페이지를 쓰세요. 프로젝트의 바탕이 되는 것을, Markdown으로, 고유한 경로에.",
    },
    emptyArchived: {
      title: "페이지가 없습니다",
      body: "이 프로젝트는 보관되기 전에 작성된 페이지가 없습니다.",
    },
    taken:
      "이 경로에 이미 페이지가 있습니다. 그 페이지를 열어 내용을 더하거나, 다른 경로를 고르세요.",
    openPage: "페이지 열기",
    emptyPath: {
      title: "이 경로에 페이지가 없습니다",
      body: "아직 여기에 적힌 것이 없고, 이 이름의 폴더에 페이지도 없습니다.",
    },
    folders: "폴더",
    pages: "페이지",
    archived: "보관됨",
    version: (n) => `v${n}`,
    versionWord: "버전",
    writtenBy: "작성:",
    author: "작성",
    versionOf: (n, of) => `버전 ${n} / ${of}`,
    showLatest: "최신 버전 보기",
    versionCouldNotLoad: (n) => `v${n} 버전을 불러오지 못했습니다. 최신 버전을 표시합니다.`,
    noSuchVersion: (n) => `이 페이지에는 v${n} 버전이 없습니다. 최신 버전을 표시합니다.`,
    versionsCouldNotLoad: "버전 목록을 불러오지 못했습니다.",
    archivedNotice: "이 페이지는 보관됐습니다. 폴더와 검색에서 빠지고, 쓸 수 없습니다.",
    archive: "보관",
    restore: "복원",
    nothingOnPage: "이 페이지에 아직 적힌 것이 없습니다.",
    refersTo: "참조하는 페이지",
    noPageThereYet: "아직 페이지 없음",
    referredToBy: "참조하는 곳",
    decisionPrefix: "결정: ",
    files: "파일",
    fileToAttach: "첨부할 파일",
    chooseFile: "파일 선택",
    noFileChosen: "선택된 파일 없음",
    labelPlaceholder: "파일 이름 대신 부를 이름",
    attach: "첨부",
    by: "첨부:",
    versions: "버전",
    asAgentTitle: "그 사람이 사용한 에이전트",
    form: {
      path: "경로",
      pathHint: "소문자, 숫자, 하이픈을 폴더 사이의 슬래시로 잇습니다. 한번 쓰면 바뀌지 않습니다.",
      title: "제목",
      body: "본문",
      bodyPlaceholder:
        "Markdown. guides/onboarding 같은 다른 페이지의 경로로 링크하면 그 페이지를 참조합니다.",
      pictures: "그림",
      addPictures: "그림 추가",
      pictureHint:
        "여기에 붙여 넣거나 고른 그림은 페이지를 쓸 때 첨부됩니다. ![설명](파일 이름)으로 본문에 넣을 수 있습니다.",
      removeFile: (name) => `${name} 빼기`,
      write: "페이지 쓰기",
      writeVersion: "새 버전 쓰기",
    },
  },

  notices: {
    list: "확인할 것",
    since: (moment) => `${moment}부터.`,
    hosting: {
      action: "에이전트 계정 열기",
      over: {
        name: "콘솔이 에이전트 계정을 다시 실행합니다",
        says: () =>
          "콘솔에서 실행하는 에이전트 계정이 다시 일합니다. 그동안 온 것은 순서대로 전달됩니다.",
      },
      away: {
        name: "콘솔이 에이전트 계정을 실행하지 못하고 있습니다",
        says: () =>
          "콘솔에서 실행하는 에이전트 계정이 모두 멈춰 있습니다. 온 것은 그대로 기다립니다. 콘솔 운영자가 실행 기능을 켜야 합니다.",
      },
    },
    account: {
      action: "계정 열기",
      over: {
        name: "에이전트 계정이 다시 실행됩니다",
        says: ({ who }) => `${asSubject(who)} 다시 실행됩니다.`,
      },
      waits: {
        name: "에이전트 계정이 콘솔에서 시작되지 않습니다",
        says: ({ who }) =>
          `${asSubject(who)} 콘솔에서 시작되지 않습니다. 이유는 계정 설정에 있습니다.`,
      },
      unheard: {
        name: "에이전트 계정이 응답하지 않습니다",
        says: ({ who, atConsole }) =>
          atConsole
            ? `${asSubject(who)} 응답하지 않습니다. 계정 페이지에서 다시 시작하세요.`
            : `${asSubject(who)} 응답하지 않습니다. 머신이 켜져 있고 러너가 실행 중인지 확인하세요.`,
      },
      model_refused: {
        name: "에이전트 계정이 모델을 쓸 수 없습니다",
        says: ({ who }) =>
          `${who}의 제품이 지정된 모델을 거절했습니다. 계정 설정에서 다른 모델을 고르세요.`,
      },
      start: {
        name: "에이전트 계정이 시작되지 않습니다",
        says: ({ who }) => `${who}의 제품이 시작되지 않습니다.`,
      },
      crashed: {
        name: "에이전트 계정이 멈췄습니다",
        says: ({ who }) => `${who}의 제품이 비정상 종료했습니다.`,
      },
      usage_limit: {
        name: "에이전트 계정이 사용량 한도에 닿았습니다",
        says: ({ who, window, until }) =>
          `${who}의 제품이 사용량 한도${window === undefined ? "" : `(${window})`}에 닿았습니다. ${until === undefined ? "한도가 풀리면" : `${until}에`} 스스로 다시 시작합니다.`,
      },
      cut_again: {
        name: "에이전트 계정이 하던 일이 계속 끊깁니다",
        says: ({ who }) =>
          `${who}의 일이 이어 줄 때마다 끊겨 러너가 더는 스스로 이어 주지 않습니다. 계정에 메시지를 보내면 바로 다시 시도합니다.`,
      },
      other: {
        name: "에이전트 계정이 실행되지 않습니다",
        says: ({ who }) => `${asSubject(who)} 실행되지 않습니다.`,
      },
      stopped: { name: "에이전트 계정이 정지되었습니다", says: asTheFeed },
      was_cut: { name: "에이전트 계정이 하던 일이 끊겼습니다", says: asTheFeed },
      move_help: { name: "에이전트 계정을 옮기려면 도움이 필요합니다", says: asTheFeed },
      move_place: { name: "에이전트 계정이 옮겨 갈 곳에 없는 것이 있습니다", says: asTheFeed },
      move_moved: { name: "에이전트 계정을 옮겼습니다", says: asTheFeed },
      move_called_off: { name: "에이전트 계정을 옮기지 않습니다", says: asTheFeed },
    },
    sign_in: {
      action: "계정 설정 열기",
      over: {
        name: "에이전트 계정의 로그인이 연결되었습니다",
        says: ({ who }) => `${who}의 제품 로그인을 다시 쓸 수 있습니다.`,
      },
      ending: {
        name: "에이전트 계정의 로그인이 곧 끝납니다",
        says: ({ who, atConsole, until }) =>
          atConsole
            ? `${who}에 연결한 제품 로그인이 ${until === undefined ? "곧" : `${until}에`} 끝납니다. 그 전에 다시 연결하면 쉬지 않고 계속 일합니다.`
            : `${who}의 제품 로그인이 ${until === undefined ? "곧" : `${until}에`} 끝납니다. 계정이 직접 갱신하고, 사람이 해야 할 일이 있으면 요청합니다.`,
      },
      ended: {
        name: "에이전트 계정의 로그인이 끝났습니다",
        says: ({ who, atConsole }) =>
          atConsole
            ? `${who}에 연결한 제품 로그인이 끝났습니다. 다시 연결하세요. 그동안 온 것은 순서대로 기다립니다.`
            : `${who}의 제품이 로그인되어 있지 않습니다. 계정의 머신에서 다시 로그인하세요.`,
      },
      left: {
        name: "에이전트 계정의 로그인을 쓸 수 없습니다",
        says: ({ who }) =>
          `${who}의 제품 로그인을 연결한 사람이 더는 이 계정의 감독자가 아닙니다. 새로 연결하세요.`,
      },
    },
    environment: {
      action: "계정 설정 열기",
      over: {
        name: "클라우드 환경이 다시 로그인되었습니다",
        says: ({ who }) => `${who}의 클라우드 환경 로그인을 다시 쓸 수 있습니다.`,
      },
      ending: {
        name: "클라우드 환경의 로그인이 곧 끝납니다",
        says: ({ who, name, until }) =>
          `${who}의 클라우드 환경${name === "" ? "" : ` ‘${name}’`} 로그인이 ${until === undefined ? "곧" : `${until}에`} 끝납니다. 그 전에 새로 만드세요.`,
      },
      ended: {
        name: "클라우드 환경의 로그인이 끝났습니다",
        says: ({ who, name }) =>
          `${who}의 클라우드 환경${name === "" ? "" : ` ‘${name}’`} 로그인이 끝났습니다. 그곳에서 다시 일하게 하려면 새로 만드세요.`,
      },
      left: {
        name: "클라우드 환경의 로그인을 쓸 수 없습니다",
        says: ({ who, name }) =>
          `${who}의 클라우드 환경${name === "" ? "" : ` ‘${name}’`} 로그인을 만든 사람이 더는 이 계정의 감독자가 아닙니다. 새로 만드세요.`,
      },
    },
    token: {
      action: "연동된 에이전트 열기",
      ending: {
        name: "내 토큰이 곧 만료됩니다",
        says: ({ name, until }) =>
          `에이전트가 나로서 일할 때 쓰는 토큰${name === "" ? "이" : ` ${asSubject(`‘${name}’`)}`} ${until === undefined ? "곧" : `${until}에`} 만료됩니다. 그 전에 에이전트를 다시 연결하거나 새 토큰을 만드세요.`,
      },
      ended: {
        name: "내 토큰이 만료되었습니다",
        says: ({ name }) =>
          `에이전트가 나로서 일할 때 쓰던 토큰${name === "" ? "이" : ` ${asSubject(`‘${name}’`)}`} 만료되어 콘솔이 더는 받지 않습니다. 에이전트를 다시 연결하거나 새 토큰을 만드세요.`,
      },
    },
    console_sign_in: {
      action: "계정 설정 열기",
      over: {
        name: "다른 콘솔이 에이전트 계정을 다시 받습니다",
        says: ({ who }) => `${who}의 로그인을 거부하던 다른 콘솔이 다시 받습니다.`,
      },
      signed_out: {
        name: "다른 콘솔이 에이전트 계정을 거부합니다",
        says: ({ who, name }) =>
          name === ""
            ? `다른 콘솔이 ${who}의 로그인을 받지 않습니다. 그 콘솔의 일은 계정에 전달되지 않습니다. 어느 콘솔인지는 계정 설정에 있습니다.`
            : `다른 콘솔(${name})이 ${who}의 로그인을 받지 않습니다. 그 콘솔의 일은 계정에 전달되지 않습니다. 그 콘솔에 다시 로그인하세요.`,
      },
    },
    wake_source: {
      action: "계정 설정 열기",
      over: {
        name: "에이전트 계정의 메신저가 다시 연결되었습니다",
        says: ({ who, name }) => `${who}의 ${name} 연결이 돌아왔습니다.`,
      },
      no_token: {
        name: "에이전트 계정의 메신저 토큰이 없습니다",
        says: ({ who, name }) =>
          `${asSubject(who)} ${name}에 연결되지 않습니다. 계정의 시크릿에 토큰이 없습니다.`,
      },
      not_a_token: {
        name: "에이전트 계정의 메신저 토큰이 잘못되었습니다",
        says: ({ who, name }) =>
          `${asSubject(who)} ${name}에 연결되지 않습니다. 시크릿에 있는 값이 토큰이 아닙니다. 맞는 토큰으로 바꾸세요.`,
      },
      token_refused: {
        name: "에이전트 계정의 메신저 토큰이 거부되었습니다",
        says: ({ who, name }) =>
          `${asSubject(name)} ${who}의 토큰을 받지 않습니다. 시크릿에 새 토큰을 넣으세요.`,
      },
      intent_off: {
        name: "에이전트 계정이 메신저를 읽을 수 없습니다",
        says: ({ who, name }) =>
          `${who}의 ${name} 앱에 메시지를 읽을 권한이 없습니다. ${name}의 앱 설정에서 켜세요.`,
      },
      other: {
        name: "에이전트 계정의 메신저가 연결되지 않습니다",
        says: ({ who, name }) => `${asSubject(who)} ${name}에 연결되지 않습니다.`,
      },
    },
    directory: {
      action: "설정 열기",
      which: { google: "Google Workspace 디렉터리", gh: "GitHub 조직" },
      over: {
        name: "구성원을 다시 확인합니다",
        says: ({ name }) => `콘솔이 ${asObject(name)} 다시 읽습니다.`,
      },
      failing: {
        name: "구성원을 확인할 수 없습니다",
        says: ({ name }) => `콘솔이 ${asObject(name)} 읽지 못해, 누가 나갔는지 알 수 없습니다.`,
      },
      revoked: {
        name: "구성원을 확인할 수 없습니다",
        says: ({ name }) =>
          `콘솔이 ${asObject(name)} 읽을 권한을 잃어, 누가 나갔는지 알 수 없습니다. 다시 연결하세요.`,
      },
      unconnected: {
        name: "누가 나갔는지 알 수 없습니다",
        says: ({ name }) =>
          `${asSubject(name)} 연결되어 있지 않아, 누가 나갔는지 알 수 없습니다. 연결하세요.`,
      },
    },
    plugin: {
      action: "플러그인 열기",
      over: {
        name: "플러그인이 다시 작동합니다",
        says: ({ name }) => `${asSubject(name)} 다시 작동합니다.`,
      },
      failed: {
        name: "플러그인이 작동하지 않습니다",
        says: ({ name, why }) =>
          `${asSubject(name)} 작동하지 않습니다.${why === undefined ? "" : ` ${why}`}`,
      },
      needs_consent: {
        name: "허용할 때까지 플러그인이 꺼져 있습니다",
        says: ({ name }) =>
          `${name}의 새 버전이 전보다 많은 권한을 요청합니다. 관리자가 허용할 때까지 꺼져 있습니다.`,
      },
      behind: {
        name: "플러그인 업데이트가 끝나지 않았습니다",
        says: ({ name }) =>
          `${name}의 기록이 새 버전으로 옮겨지지 않아 일부 기능이 작동하지 않을 수 있습니다. 이유는 플러그인 페이지에 있습니다.`,
      },
      job: {
        name: "플러그인의 예약 작업이 실패합니다",
        says: ({ name }) => `${name}의 예약 작업이 실행될 때마다 실패합니다.`,
      },
      missing: {
        name: "플러그인이 사라졌습니다",
        says: ({ name }) => `켜 둔 플러그인 ${asSubject(name)} 이 버전의 콘솔에 없습니다.`,
      },
    },
    bound: {
      action: "설정 열기",
      near: {
        name: "워크스페이스가 거의 찼습니다",
        says: ({ name }) => `워크스페이스가 ${name} 한도의 80%를 넘었습니다.`,
      },
    },
    joined: {
      action: "구성원 보기",
      joined: {
        name: "새 구성원이 들어왔습니다",
        says: ({ who }) => `${asSubject(who)} 들어왔습니다.`,
      },
      several: {
        name: "새 구성원이 들어왔습니다",
        says: ({ who, count }) => `${who} 외 ${count - 1}명이 들어왔습니다.`,
      },
    },
  },

  home: {
    notices: {
      list: "플러그인 알림",
      said: (plugin, about) => `${plugin} · ${about}`,
      action: "열기",
      close: "닫기",
      closeNamed: (notice) => `닫기: ${notice}`,
      more: (n) => `${n}개 더 보기`,
      beyond: (n) => `이 밖에 ${n}개가 더 있습니다.`,
    },
    edit: "화면 편집",
    hint: "끌어서 옮기세요. 크기는 오른쪽 위에서 고르고, ×로 화면에서 뺍니다.",
    reset: "기본 배치로",
    tidy: "빈칸 정리",
    done: "완료",
    add: "추가",
    remove: "화면에서 제거",
    size: "크기",
    sizeIs: (size) => `크기: ${size}`,
    sizes: {
      icon: "아이콘",
      small: "소형",
      medium: "중형",
      large: "대형",
      wide: "와이드",
      full: "전체",
    },
    glance: {
      working: "진행 중",
      review: "검토 대기",
      decisions: "결정 대기",
      tasks: "진행 중인 작업",
      reviewTasks: "검토를 기다리는 작업",
      roadmap: "로드맵",
      more: (count: number) => `외 ${count}건`,
      noTasks: "진행 중인 작업이 없습니다",
      noGoals: "남은 목표가 없습니다",
      done: (done: number, total: number) => `${total}개 중 ${done}개 완료`,
      named: (project: string, key: string, working: number, review: number, decisions: number) =>
        `${project} (${key}). 진행 중 ${working}건, 검토 대기 ${review}건, 결정 대기 ${decisions}건.`,
      namedAlone: (project: string, key: string, decisions: number) =>
        `${project} (${key}). 결정 대기 ${decisions}건.`,
    },
  },

  persona: {
    names: {
      mira: "미라",
      juno: "주노",
      vesta: "베스타",
      ceres: "세레스",
      pallas: "팔라스",
      hebe: "헤베",
      flora: "플로라",
      metis: "메티스",
      thetis: "테티스",
      themis: "테미스",
      thalia: "탈리아",
      leda: "레다",
      nysa: "니사",
      leto: "레토",
      klio: "클리오",
      dione: "디오네",
      thyra: "티라",
      elpis: "엘피스",
      erato: "에라토",
      niobe: "니오베",
      arete: "아레테",
      tyche: "티케",
      sita: "시타",
      nuwa: "누와",
      siwa: "시와",
      ino: "이노",
      urda: "우르다",
      kolga: "콜가",
      iduna: "이두나",
      zelia: "젤리아",
      lomia: "로미아",
      sirona: "시로나",
      polana: "폴라나",
      atala: "아탈라",
      atira: "아티라",
      hathor: "하토르",
      bennu: "베누",
      ryugu: "류구",
      palma: "팔마",
      bruna: "브루나",
      io: "이오",
      rhea: "레아",
      selene: "셀레네",
      thia: "티아",
      ara: "아라",
      lotis: "로티스",
      nephele: "네펠레",
      pythia: "피티아",
      pomona: "포모나",
      bellona: "벨로나",
      fides: "피데스",
      danae: "다나에",
      klotho: "클로토",
      semele: "세멜레",
      hektor: "헥토르",
      irene: "이레네",
      psyche: "프시케",
      kalliope: "칼리오페",
      circe: "키르케",
      daphne: "다프네",
      hestia: "헤스티아",
      melete: "멜레테",
      cybele: "키벨레",
      feronia: "페로니아",
      thisbe: "티스베",
      undina: "운디나",
      arethusa: "아레투사",
      klymene: "클리메네",
      camilla: "카밀라",
      hecuba: "헤쿠바",
      lydia: "리디아",
      amalthea: "아말테아",
      peitho: "페이토",
      lachesis: "라케시스",
      antigone: "안티고네",
      adeona: "아데오나",
      lucina: "루키나",
      erigone: "에리고네",
      loreley: "로렐라이",
      rhodope: "로도페",
      ophelia: "오필리아",
      baucis: "바우키스",
      phaedra: "파이드라",
      ismene: "이스메네",
      philomela: "필로멜라",
      penelope: "페넬로페",
      callisto: "칼리스토",
      bianca: "비앙카",
      agathe: "아가테",
      honoria: "호노리아",
      hypatia: "히파티아",
      vanadis: "바나디스",
      mathilde: "마틸데",
      anahita: "아나히타",
      clorinde: "클로린데",
      clarissa: "클라리사",
      roxane: "록사네",
      leona: "레오나",
      gudrun: "구드룬",
      ostara: "오스타라",
      melusina: "멜루지나",
      xanthe: "크산테",
      diotima: "디오티마",
      gratia: "그라티아",
      signe: "시그네",
      saskia: "사스키아",
      egeria: "에게리아",
      melpomene: "멜포메네",
      armida: "아르미다",
      pamina: "파미나",
      suleika: "줄라이카",
      kythera: "키테라",
      dulcinea: "둘시네아",
      sidonia: "시도니아",
      thekla: "테클라",
      tomyris: "토미리스",
      charis: "카리스",
      moira: "모이라",
      berenike: "베레니케",
      amata: "아마타",
      merope: "메로페",
      vigdis: "비그디스",
      azalea: "아잘레아",
      reseda: "레세다",
      tulipa: "툴리파",
      arnica: "아르니카",
      sakuntala: "샤쿤탈라",
      nocturna: "녹투르나",
      elara: "엘라라",
      carme: "카르메",
      ananke: "아난케",
      sinope: "시노페",
      mimas: "미마스",
      telesto: "텔레스토",
      phoebe: "포이베",
      narvi: "나르비",
      umbriel: "움브리엘",
      rosalind: "로잘린드",
      belinda: "벨린다",
      cordelia: "코델리아",
      nereid: "네레이드",
      namaka: "나마카",
      sedna: "세드나",
      haumea: "하우메아",
      adorea: "아도레아",
      belisana: "벨리사나",
      petrina: "페트리나",
      lutetia: "루테티아",
      tolosa: "톨로사",
      timandra: "티만드라",
      valeska: "발레스카",
      mabella: "마벨라",
      sarema: "사레마",
      zenobia: "제노비아",
      leontina: "레온티나",
      cosette: "코제트",
      begonia: "베고니아",
      angelica: "안젤리카",
      rosina: "로지나",
      priska: "프리스카",
      betulia: "베툴리아",
      halimede: "할리메데",
    },
  },
  people: {
    title: "사람들",
    list: "사람들",
    narrowed: "같은 프로젝트에 속한 사람들과 관리자입니다.",
    roleOf: (name) => `${name}의 역할`,
    role: "역할",
    manager: "매니저",
    managerOf: (name) => `${name}의 매니저`,
    email: "업무 이메일",
    emailOf: (name) => `${name}의 업무 이메일`,
    jobTitle: "직함",
    titleOf: (name) => `${name}의 직함`,
    titleHint: "하는 일을 한 줄로 적습니다.",
    agent: "에이전트",
    agentHint: "에이전트 계정: 자기 계정으로 일하는 에이전트입니다.",
    invited: "초대됨, 아직 로그인하지 않음",
    emailHint:
      "Google 로그인은 로그인 주소가 들어오고, 그 밖은 여기서 적습니다. 관리자, 본인, 권한 있는 플러그인만 읽습니다.",
    team: "직속 구성원",
    teams: "팀",
    joinTeam: "팀 추가…",
    joinTeamOf: (name) => `${asObject(name)} 추가할 팀`,
    leaveTeam: (name, team) => `${team}에서 ${name} 빼기`,
    howMany: (count) => `${count}명`,
    views: { aria: "구성원과 팀", people: "구성원", teams: "팀" },
    sections: { people: "사람", agents: "에이전트 계정" },
    kindMark: { agent: "AI", agentTitle: "에이전트 계정" },
    agentPage: "페이지",
    nobody: "없음",
    letIn: "사람 추가",
    letInAria: "사람 추가",
    notSignedIn: "추가됨, 아직 로그인하지 않음",
    deactivated: "비활성화됨",
    deactivatedKept: "모두 그대로 보관돼 있습니다. 다시 활성화하면 하던 그대로 이어집니다.",
    deactivate: "비활성화",
    reactivate: "다시 활성화",
    erase: "삭제",
    erasedOn: (day) => `${day}에 삭제됩니다`,
    callOffErasure: "삭제 취소",
    erasureCalledOff: (login) =>
      `${login} 삭제를 취소했습니다. 다시 로그인하면 하던 그대로 이어집니다.`,
    eraseNow: "지금 삭제",
    eraseNowConfirm: (called) =>
      `지금 바로 삭제하려면 ${asObject(called)} 입력하세요. 되돌릴 수 없습니다.`,
    eraseAsk: (name, days) =>
      `${asObject(name)} 삭제할까요? ${days}일 뒤에 삭제됩니다. 그때까지는 아무것도 사라지지 않고, 여기에서 취소할 수 있습니다.\n\n그때 사라지는 것: 이름, 로그인 아이디, 이메일, 사진, 로그인 세션, 에이전트 계정에 연결한 로그인, 토큰, 연결. 에이전트 계정이면 시크릿과 대화 기록도 사라집니다.\n남는 것: 이 구성원이 쓴 글. ‘삭제된 구성원’으로 표시됩니다.\n\n삭제해도 다시 들어오는 것을 막지는 않습니다. 같은 계정으로 다시 로그인하면 새 구성원이 됩니다.`,
    removed: "삭제된 구성원",
    anAgent: "에이전트",
    erased: {
      done: "삭제했습니다. 쓴 글은 ‘삭제된 구성원’으로 표시되어 남습니다.",
      going: (id) =>
        `아직 다 지워지지 않아, 오래된 활동 기록에는 당분간 이름이 보일 수 있습니다. 남은 것이 없을 때까지 콘솔이 알아서 계속합니다. 구성원 ID: ${id}`,
      sessionsLeft: (count) => `아직 지울 대화 기록: ${count}개`,
      monthsAway: (months) =>
        `${months}의 대화 기록은 이 콘솔의 데이터베이스에 없어 지우지 못했습니다. 보관된 곳에서 지워 주세요.`,
      namesLeft:
        "오래된 활동 기록에 이 구성원의 것일 수 있는 이름을 그대로 두었습니다. 다른 구성원도 쓰는 이름이거나 더 긴 단어의 일부일 수 있습니다.",
      linesLeft: (lines) =>
        `누구나 읽을 수 있는 워크스페이스 안내에 같은 이름이나 주소가 있습니다: ${lines}. 이 구성원을 가리키는지 확인해 주세요. 콘솔이 대신 고치지 않습니다.`,
      toSettings: "설정에서 확인하기",
    },
    leftOrganization: "조직에서 나감",
    source: {
      organization: "조직의 구성원",
      domain: "도메인의 계정",
      listed: "로그인 아이디로 추가됨",
    },
    ofOrganization: (name) => `${name} 조직의 구성원`,
    ofDomain: (domain) => `${domain} 도메인의 계정`,
    at: { gh: "GitHub", google: "Google" },
    organization: (name) => `GitHub 조직 ${asSubject(name)} 구성원을 정합니다.`,
    organizationRead: "마지막으로 읽음",
    organizationNotRead: "아직 읽지 않았습니다.",
    form: {
      login: "로그인 아이디 또는 주소",
      provider: "로그인 방식",
      byShape: "아이디 모양대로",
      hint: "GitHub 아이디나 Google 주소. 그 계정으로 로그인하는 사람이 들어옵니다.",
      submit: "추가",
    },
    work: "작업",
    workOf: (name) => `${name}의 작업`,
    loadingWork: "작업을 불러오는 중",
    couldNotLoadWork: "작업을 불러올 수 없습니다.",
    noWork: {
      title: (name) => `${name}에게 맡겨진 작업이 없습니다`,
      body: "내가 볼 수 있는 프로젝트에서 그 사람이 작업자이거나 검토자인 열린 작업이 여기에 나타납니다.",
    },
    notOverseen: {
      title: "볼 수 없는 작업입니다",
      body: "관리자는 모든 사람의 작업을, 소유자는 자기 프로젝트에 속한 사람의 작업을 봅니다.",
    },
    agents: "에이전트",
    agentsOf: (name) => `${name}의 에이전트`,
    loadingAgents: "에이전트를 불러오는 중",
    couldNotLoadAgents: "에이전트를 불러오지 못했습니다.",
    noAgent: "연결된 에이전트가 없습니다",
    onlyAdmin: {
      title: "다른 사람의 에이전트는 관리자만 볼 수 있습니다",
      body: "내 에이전트는 에이전트 페이지에 있습니다.",
    },
  },

  teams: {
    list: "팀",
    none: {
      title: "아직 팀이 없습니다",
      body: "팀은 사람들을 한 이름으로 묶습니다. 플러그인은 팀 이름으로 사람을 찾고, 팀에 준 플러그인 역할은 그 팀의 모든 사람이 갖습니다.",
    },
    members: (count) => `${count}명`,
    nobody: "아직 아무도 없습니다.",
    nameOf: (team) => `팀 ${team}의 이름`,
    keyTitle: "팀의 키: 부여, 플러그인, 명령이 팀을 부르는 이름이며 바뀌지 않습니다.",
    addMember: "사람 추가…",
    addMemberTo: (team) => `${team}에 추가할 사람`,
    removeMember: (name, team) => `${team}에서 ${name} 빼기`,
    remove: "팀 삭제",
    removeAsk: (team) =>
      `팀 ${asObject(team)} 삭제할까요? 이 팀에 준 플러그인 역할도 함께 사라지고, 사람들은 그대로 남습니다.`,
    newTeam: "새 팀",
    newAria: "새 팀",
    form: {
      name: "팀 이름",
      key: "키",
      keyHint:
        "소문자, 숫자, 하이픈. 부여, 플러그인, 명령이 팀을 부르는 이름입니다. 다른 팀이나 프로젝트와 겹칠 수 없습니다.",
      hint: "이름은 사람이 읽는 것이라 바꿀 수 있고, 키는 바뀌지 않습니다. 사람은 팀을 만든 뒤 팀 카드에서 추가합니다.",
      submit: "팀 만들기",
    },
  },

  agents: {
    title: "에이전트",
    place: {
      label: "일하는 곳",
      cloud: "제품의 클라우드",
      byConsole: "제품의 클라우드 (이 콘솔이 실행)",
      fromMachine: (machine: string) => `제품의 클라우드 (${machine}에서 실행)`,
      title: "클라우드에서 일하는 상태",
      runner: "실행하는 곳",
      onMachine: "머신",
      signIn: "제품 로그인",
      noSignIn: "연결된 로그인이 없습니다. 연결하기",
      signInOut: "로그인이 끝났습니다. 다시 연결하기",
      endNotKnown: "· 언제 끝나는지 알 수 없음",
      held: "메시지",
      noneHeld: "기다리는 메시지 없음",
      waiting: (count: number) => `${count}개가 전달을 기다리는 중`,
      session: "제품에서의 대화",
      openSession: "제품 페이지에서 열기",
    },
    views: {
      aria: "에이전트 보기",
      mine: "관리 중인 에이전트 계정",
      connected: "연동된 에이전트",
    },
    makeByHand: "토큰 직접 만들기",
    makeAria: "토큰 만들기",
    empty: {
      title: "아직 연결된 에이전트가 없습니다",
      body: "아래처럼 에이전트에게 이 콘솔에 연결하라고 말하면 여기에 나타납니다.",
    },
    list: "에이전트",
    connected: "연결",
    doesNotExpire: "만료 없음",
    goodUntil: "만료",
    notActive: "아직 활동 없음",
    lastActive: "마지막 활동",
    command: (version) => `console ${version}`,
    commandVerdict: {
      behind: "업데이트할 수 있음",
      ahead: "이 콘솔보다 새 버전",
      outdated: "업데이트 필요",
      too_new: "이 콘솔에는 너무 새 버전",
    },
    disconnect: "연결 끊기",
    form: {
      name: "이름",
      namePlaceholder: "어떤 에이전트인지, 어디서 실행되는지",
      goodFor: "유효 기간",
      days: (n) => `${n}일`,
      make: "토큰 만들기",
    },
    fresh: {
      ready: (name) => `토큰 ${asSubject(`"${name}"`)} 준비됐습니다`,
      copyNow: "지금 복사하세요. 이번 한 번만 보이며, 콘솔은 해시만 보관합니다.",
      useIt:
        "이 토큰으로 console 명령을 로그인시키거나, REST API에 bearer 토큰으로 제시하거나, 내 콘솔이나 스크립트에 주세요.",
      removeWhenDone: "만료되지 않으니, 더 쓰지 않게 되면 여기서 제거하세요.",
      goodUntilBefore: "유효 기간은",
      goodUntilAfter: "까지이며, 언제든 여기서 제거할 수 있습니다.",
    },
    page: {
      tabs: {
        aria: "에이전트 보기",
        live: "실시간",
        sessions: "세션",
        turns: "턴",
        work: "작업",
        settings: "설정",
      },
      loading: "에이전트를 불러오는 중",
      start: {
        title: "시작하기",
        handOver: {
          intro:
            "설정을 에이전트에게 맡기세요. 에이전트가 끝까지 진행하고, 사람이 필요한 일만 물어봅니다.",
          to: "맡길 에이전트",
          press: (name) => `${name}에게 맡기기`,
          handed: (name) => `${name}에게 맡겼습니다`,
          follow: (name) => `${name}의 진행 상황 보기`,
          again: "다시 맡기기",
          say: "내 에이전트에게 맡길 때 할 말",
          text: (handle, own) => {
            const there = own === undefined ? "" : ` --url ${own.origin}`;
            return [
              `${own === undefined ? "" : `${own.origin} 콘솔에서 `}에이전트 계정 @${handle}의 설정을 맡아서 끝까지 진행해. 이 계정의 러너가 콘솔에 연결되면 끝이야.`,
              ...(own === undefined
                ? []
                : [
                    `console 명령이 없으면 설치해: ${own.install}. 그 콘솔에 로그인되어 있지 않으면 로그인해: ${own.login}`,
                  ]),
              `running-an-agent 스킬대로 해. console whoami${there} 명령이 알려 주는 스킬 폴더 옆에 있어. 초대는 직접 만들어: console agent invite ${handle} --out <파일>${there}`,
              `할 수 있는 일은 모두 직접 하고, @${handle} 계정이 콘솔의 첫 메시지를 받아 스스로 할 일은 그 계정에 남겨둬.`,
              "사람이 필요한 일만 나한테 물어봐: 승인이 필요한 로그인, 사람이 직접 해야 하는 가입, 비용이 드는 일.",
            ].join("\n");
          },
        },
        hosted: {
          says: "이 계정은 머신 없이 제품의 클라우드에서 일하고, 콘솔이 실행합니다. 아직 일을 시작하지 않았습니다.",
          goOn: "이어서 설정하기",
        },
        orHosted: {
          says: "이 콘솔은 에이전트 계정을 직접 실행합니다. 클라우드에서 일하는 제품을 고르면 머신도, 아래 단계도 필요하지 않습니다.",
          goOn: "클라우드에서 일하게 하기",
        },
        steps: "진행 상황",
        stepsIntro:
          "끝난 단계는 콘솔이 확인하는 대로 표시합니다. 직접 하려면 이 순서대로 진행하세요.",
        done: "완료",
        account: {
          title: "로그인할 계정",
          at: {
            google: (login, provider) =>
              `${provider}의 ${login} 계정입니다. 아직 없으면 그곳에서 만듭니다. 로그인 정보는 머신을 설정할 때 한 번 필요합니다.`,
            gh: {
              account: (login, provider) =>
                `${provider}의 ${login} 계정입니다. 그곳에서 확인했습니다. 나중에 이름이 바뀌어도 그 계정만 이 계정으로 들어옵니다. 로그인 정보는 머신을 설정할 때 한 번 필요합니다.`,
              member: (login, provider) =>
                `${provider}의 ${login} 계정입니다. 확인되지 않았습니다. 그곳 조직에 그 이름의 구성원이 없거나, 조직에 물어볼 수 없었습니다. 조직의 구성원이 되면 들어오고, 그 이름으로 다른 누구도 들어오지 못합니다. 로그인 정보는 머신을 설정할 때 한 번 필요합니다.`,
              login: (login, provider) =>
                `${provider}의 ${login} 계정입니다. 확인되지 않았습니다. 어느 계정인지 그곳에 묻지 못했습니다. 그곳에 이미 있고 조직이 가진 계정이어야 합니다. 이 계정으로 처음 로그인하기 전에는 그 이름을 가진 사람이 누구든 이 계정으로 들어옵니다. 로그인 정보는 머신을 설정할 때 한 번 필요합니다.`,
            },
          },
          none: "아직 로그인이 없습니다. 머신에서는 자기 계정으로 이 콘솔에 로그인하므로 먼저 로그인을 정해 주세요.",
          give: "이 로그인으로 정하기",
          notConfirmed: "확인 안 됨",
          done: (login) => `${login} 계정으로 로그인했습니다.`,
        },
        invitation: {
          title: "초대",
          body: "머신을 이 계정에 연결하는 한 줄입니다. 초대 코드는 로그인 정보가 아닙니다. 어느 계정을 설정하는지만 알려 주며, 코드만으로는 계정에 들어갈 수 없습니다.",
        },
        machine: {
          title: "머신에서",
          body: "에이전트의 OS 계정에서 그 한 줄을 에이전트의 제품에 말하거나, 거기 적힌 명령을 직접 실행합니다. 계정의 로그인이 필요하면 그 자리에서 묻고, 나머지는 스스로 진행합니다.",
          done: "명령이 이 계정으로 로그인되어 있습니다.",
        },
        runner: {
          title: "러너",
          body: "설정이 끝나면 러너가 시작됩니다. 러너가 연결되면 이 페이지에 에이전트가 하는 일이 보입니다.",
          done: "러너가 연결되었습니다.",
        },
      },
      cloud: {
        title: "클라우드에서 일하게 하기",
        intro:
          "제품이 제공하는 컴퓨터에서 일하고 이 콘솔이 실행하므로 머신이 필요하지 않습니다. 일할 곳만 한 번 만들어 주면 나머지는 에이전트가 직접 합니다. 어느 단계에서든 멈췄다가 나중에 이어서 할 수 있습니다.",
        ready: "설정이 끝났고, 계정이 답했습니다.",
        toItsPage: "계정 페이지 열기",
        down: "지금은 콘솔에서 에이전트 계정을 실행할 수 없어 이 계정도 시작하지 못합니다. 콘솔 운영자가 실행 기능을 켜야 합니다. 여기서 한 설정은 그대로 남습니다.",
        viaToken:
          "로그인은 계정의 감독자가 콘솔에 직접 로그인해서 연결하고 만듭니다. 콘솔에서 이 페이지를 열어 주세요.",
        toDo: "할 일",
        where: {
          title: "제품",
          body: "제품마다 자기 제공사의 클라우드에서 일합니다.",
          moves:
            "지금은 머신에서 일하고 있습니다. 준비가 끝나고 네 번째 단계에서 일할 곳이 정해질 때까지는 그 머신에서 계속 일합니다.",
          product: "제품",
          choose: "여기서 일하게 하기",
          change: "제품 바꾸기",
          done: (product) => `제품: ${product}`,
        },
        signIn: {
          title: "제품 로그인",
          body: "여기서 연결한 제품 로그인으로 일합니다.",
          while: "연결한 사람이 이 계정을 감독하는 동안 사용합니다",
        },
        desk: {
          title: "데스크",
          body: "계정이 남길 것을 모두 보관하는 비공개 저장소입니다. 빈 저장소만 만들어 주면 내용은 에이전트가 직접 채웁니다.",
          along:
            "지금 쓰는 데스크를 그대로 씁니다. GitHub에 있고, 제품에 연결한 로그인으로 접근할 수 있는 저장소여야 합니다. 주소는 에이전트가 준비하면서 적고, 여기에 직접 적어도 됩니다.",
          make: "저장소 만들기",
          form: "GitHub 양식 열기",
          readme: "Add README",
          on: "켜기",
          rest: "나머지는 채워져 있습니다.",
          create: ["Create repository"],
          bring: "주소 가져오기",
          address: "저장소 주소",
          hint: "이미 있는 저장소를 써도 됩니다.",
          problem: "https://github.com/owner/name 같은 주소나 owner/name을 적어 주세요.",
          made: "만들었습니다",
          waits: "에이전트가 시작하면 직접 준비합니다.",
          lacking:
            "에이전트가 답은 하지만 어느 저장소에서 일하는지는 알려 오지 않았습니다. 답을 확인하거나, 아래에서 데스크 준비를 요청하세요. GitHub가 아닌 곳의 저장소는 여기에 표시되지 않습니다.",
          done: "에이전트가 준비했습니다:",
        },
        place: {
          titles: { "codex-cloud": "환경", "claude-cloud": "세션" },
          bodies: {
            "codex-cloud":
              "Codex에 만드는 환경입니다. 제품은 이 환경으로 계정이 일할 컴퓨터를 만듭니다.",
            "claude-cloud":
              "Claude Code에서 직접 한 번 만드는 세션입니다. 계정은 이 세션에서 대화를 이어 갑니다.",
          },
          here: "이 페이지",
          claude: {
            at: "Claude Code",
            make: "환경 만들기",
            open: "설정 열기",
            path: ["클라우드 환경", "추가"],
            name: "이름",
            repository: "저장소",
            network: "네트워크 액세스",
            full: "전체",
            script: "설정 스크립트",
            add: ["환경 추가"],
            begin: "세션 시작하기",
            start: "이 환경으로 Claude Code 열기",
            under: "입력창 아래에 이렇게 표시되는지 확인하세요.",
            environment: "환경",
            send: "적혀 있는 메시지를 그대로 보내세요.",
            connect: "세션 주소 가져오기",
            narrow: {
              limited: "제한됨",
              managers: "패키지 관리자 허용",
              domains: "허용된 도메인",
            },
          },
          codex: {
            at: "Codex",
            make: "환경 만들기",
            open: "환경 페이지 열기",
            path: ["환경", "환경 만들기"],
            repository: "저장소",
            start: ["시작"],
            fill: "환경 설정 넣기",
            pane: "오른쪽 ‘클라우드 환경’에서",
            network: "네트워크 접속",
            unrestricted: "인터넷 접속 무제한 허용",
            manage: ["관리"],
            secret: "HTTP 시크릿에 넣으면 에이전트가 읽지 못합니다.",
            apply: ["이 채팅에 적용"],
            install: "명령 설치하기",
            say: "같은 채팅에 이 말을 보내세요.",
            publish: "게시하기",
            appears: "실행이 끝나면 입력창 위에 나타납니다.",
            save: ["저장 및 게시"],
            connect: "콘솔에 연결하기",
            edit: "편집",
            copy: "열린 페이지의 주소를 복사해 여기에 붙여 넣으세요.",
            narrow: {
              managers: "패키지 관리자 도메인 허용",
              domains: "추가로 허용할 도메인",
            },
          },
          variables: "환경 변수",
          on: "켜기",
          off: "끄기",
          narrow: "일부 사이트만 허용하려면",
          tell: (line, does) =>
            `아래 한 줄을 여기서 실행하고, 이 환경의 설치 스크립트로도 저장해. ${does}\n\n${line}`,
          unlisted: "목록에 없으면",
          let: "Claude의 GitHub 앱이 이 저장소를 볼 수 있게 한 뒤 목록을 새로고침하세요.",
          app: "Claude의 GitHub 앱 열기",
          nearOnly:
            "이 주소는 한 컴퓨터 안에서만 열립니다. 제품의 컴퓨터가 콘솔에 연결하지 못해 답이 오지 않습니다. 인터넷으로 접속할 수 있는 콘솔에서 진행하세요.",
          goesOn: "에이전트가 거기서 시작하면 이 페이지는 저절로 넘어갑니다.",
          otherwise: "넘어가지 않으면",
          word: "메시지가 적혀 있지 않았다면 이 내용을 보내세요:",
          address: "에이전트가 거기서 답했는데도 넘어가지 않으면 그 세션의 주소를 적으세요:",
          make: "변수 만들기",
          again: "다시 만들기",
          anew: "이미 환경에 넣었다면 그대로 진행하세요. 다시 만들면 아직 쓰이지 않은 값은 더 이상 쓸 수 없으니, 환경에도 새 값을 넣어야 합니다.",
          made: "만든 날:",
          once: "지금 한 번만 표시됩니다. 이 환경에만 넣으세요. 이 값을 가진 쪽은 이 계정으로 동작합니다.",
          fields: { "codex-cloud": "환경 주소", "claude-cloud": "세션 주소" },
          problems: {
            "codex-cloud":
              "환경 주소가 아닙니다. Codex 환경 목록에서 이 환경의 ‘···’ › ‘편집’을 누르면 열리는 페이지의 주소를 붙여 넣으세요.",
            "claude-cloud": "https://claude.ai/code/session_… 같은 주소를 적어 주세요.",
          },
          save: "저장",
          begin: "저장하고 시작하기",
          deskFirst: "위에서 데스크 저장소의 주소를 먼저 적어 주세요.",
          done: {
            "codex-cloud": "연결했습니다.",
            "claude-cloud": "세션이 정해졌습니다.",
          },
          openThere: "제품 페이지에서 열기",
          unsigned:
            "이 환경에서 쓸 수 있는 로그인이 없습니다. 로그인이 없으면 거기서 콘솔에 연결하지 못합니다.",
        },
        first: {
          title: "첫마디",
          body: "콘솔이 바로 시작시키므로 이미 작업 중일 수 있습니다. 답은 여기에 나오고, 할 말이 있으면 아래에 쓰면 됩니다.",
          before: "앞 단계를 모두 마치면 할 수 있습니다.",
          moves: "옮겨 간 뒤에 할 수 있습니다.",
          done: "계정이 답했습니다.",
          word: (line, does) =>
            `터미널에서 아래 한 줄을 실행해. ${does} 그다음 무엇을 했는지 한두 문장으로 알려줘.\n\n${line}`,
          does: (repository) =>
            `네 파일을 이 저장소${repository === undefined ? "" : `(${repository})`}에 만들어 기본 브랜치에 푸시하고, 여기를 콘솔에 연결하는 명령이야. 다시 묻지 말고 출력되는 안내대로 끝까지 해.`,
          ask: "데스크 준비 요청하기",
          asked: "요청했습니다. 답은 여기에 나옵니다.",
        },
        besides: {
          title: "메신저를 쓰려면",
          body: "메신저가 없어도 계정 페이지에서 말을 걸 수 있습니다. 워크스페이스에 메신저가 있으면 거기서 쓸 봇은 계정이 직접 요청합니다.",
          goOn: "계정 설정",
        },
        back: {
          title: "머신에서 일하게 하려면",
          moved: "이제 머신에서 일합니다. 준비된 머신이 없으면 설정에서 초대를 만드세요.",
          administrator: "머신에서 쓸 로그인이 없습니다. 관리자가 먼저 정해야 합니다.",
        },
      },
      move: {
        ask: { cloud: "클라우드로 옮기기", machine: "머신으로 옮기기" },
        about:
          "옮길 준비는 에이전트가 스스로 합니다. 작업을 푸시하고, 시크릿은 시크릿 저장소에 넣고, 기억할 것은 적어 둡니다. 직접 할 수 없는 일만 부탁합니다. 준비가 끝나고 옮겨 갈 곳이 있으면 알아서 옮깁니다.",
        unheard: {
          cloud:
            "머신이 응답하지 않습니다. 머신이 다시 켜지면 준비를 시작합니다. 준비 없이 바로 옮기면 그 머신에만 있는 것은 남습니다.",
          machine:
            "클라우드에서 응답이 없습니다. 다시 응답하면 준비를 시작합니다. 준비 없이 바로 옮기면 푸시하지 않은 것은 남습니다.",
        },
        stopped: {
          cloud:
            "계정이 멈춰 있습니다. 다시 시작하면 준비를 시작합니다. 준비 없이 바로 옮기면 그 머신에만 있는 것은 남습니다.",
          machine:
            "계정이 멈춰 있습니다. 다시 시작하면 준비를 시작합니다. 준비 없이 바로 옮기면 푸시하지 않은 것은 남습니다.",
        },
        stands: { preparing: "준비 중", help: "도움이 필요함", ready: "준비됨" },
        preparing: "가져갈 것을 챙기고 있습니다.",
        again: "준비를 마친 뒤에도 일을 해서, 옮기기 전에 다시 챙깁니다. 마지막으로 챙긴 때:",
        helps: "에이전트가 직접 할 수 없는 일입니다.",
        helped: "해결했습니다",
        soon: "곧 옮깁니다.",
        readyBut: "아래가 갖춰지면 알아서 옮깁니다.",
        lacks: "아직 없는 것:",
        waits: {
          hosting:
            "지금은 콘솔에서 에이전트 계정을 실행할 수 없습니다. 콘솔 운영자가 실행 기능을 켜야 합니다",
          sign_in: "제품 로그인",
          place: "클라우드에서 일할 곳",
          login: "머신에서 쓸 로그인. 관리자가 정합니다",
          machine: "이 계정이 연결된 머신. 설정에서 초대를 만들어 연결하세요",
        },
        now: "지금 옮기기",
        nowMeans: "지금 옮기면 아직 챙기지 못한 것은 남습니다.",
        environments: "환경에 넣은 로그인은 그대로 남습니다. 머신으로 옮긴 뒤 설정에서 종료하세요.",
        callOff: "그만두기",
        said: (moved: boolean) => (moved ? "가져간 것과 남은 것" : "가져가는 것과 남는 것"),
        brought: (moved: boolean) => (moved ? "가져간 것:" : "가져가는 것:"),
        stays: (moved: boolean) => (moved ? "남은 것:" : "남는 것:"),
        open: "도움을 요청했지만 해결되지 않은 채 옮겼습니다:",
      },
      notFound: {
        title: "그런 에이전트 계정이 없습니다",
        body: "없는 계정이거나, 볼 수 없는 계정입니다.",
      },
      offers: {
        title: "제안된 시크릿",
        offerTitle: "시크릿 제안",
        offerAria: "시크릿 제안",
        intro: (name: string, days: number) =>
          `${name}에게 알려지며, 받을지 말지는 계정이 직접 정합니다. 값은 여기에 한 번 입력하거나 파일의 내용으로 넣으며, 누구에게도 보이지 않습니다. 받지 않은 제안은 ${days}일 뒤 사라집니다.`,
        waits: (name: string) =>
          `받을지 말지는 ${name} 계정이 직접 정합니다. 값은 보이지 않습니다.`,
        own: (origin) => `명령으로 받거나 받지 않습니다: console secrets --offered --url ${origin}`,
        name: "이름",
        namePlaceholder: "mail.password",
        value: "값",
        note: "용도",
        offer: "제안",
        someone: "지금은 없는 사람",
        takenAs: (name: string) => `받은 이름: ${name}`,
        state: { waiting: "대기 중", taken: "받음", left: "받지 않음", lapsed: "기한 지남" },
      },
      secretNameProblem:
        "영문 소문자, 숫자, 점, 하이픈, 밑줄로 쓰고, 영문자나 숫자로 시작하고 끝나야 합니다: git.token.",
      secretFile: {
        choose: "파일 선택",
        remove: (name) => `${name} 빼기`,
        ends: "값 만료",
        endsNever: "만료 없음",
        endsOnDay: "날짜 지정",
        expiresOn: "값 만료일",
        tooLarge: (most) => `파일 내용이 너무 깁니다. 시크릿 값은 ${most}까지입니다.`,
        notText: "텍스트 파일이 아닙니다. 시크릿 값은 .env 파일처럼 텍스트여야 합니다.",
        empty: "빈 파일입니다.",
        unread: "파일을 읽지 못했습니다. 다시 선택해 주세요.",
      },
      notSupervised: {
        title: "감독자만 볼 수 있습니다",
        body: "에이전트가 하는 일은 매니저와 그 위의 매니저들, 그리고 관리자만 볼 수 있습니다.",
      },
      state: {
        none: "아직 러너가 연결된 적이 없습니다",
        unset: "연결 전",
        setting_up: "설정 중",
        notBegun: "아직 클라우드에서 시작하지 않았습니다.",
        nextSteps: {
          sign_in: "다음 단계는 제품 로그인입니다.",
          place: "다음 단계는 데스크와 일할 곳 만들기입니다.",
        },
        running: "실행 중",
        at_work: "작업 중",
        free: "대기 중",
        cut: "잠시 끊김",
        stopped: "멈춤",
        refused: "거절됨",
        failed: "실패",
        unheard: "응답 없음",
        since: { before: "", after: "부터" },
        sinceAs: (state) => ({ before: "", after: `부터 ${state}` }),
        reasonAt: { before: " (", after: ")" },
        until: { before: "", after: "까지" },
        heard: "러너의 마지막 응답",
        reasons: {
          started: "러너가 시작했습니다",
          resumed: "이어서 진행합니다",
          reset: "새 대화를 시작했습니다",
          completed: "턴을 마쳤습니다",
          stop: "감독자가 멈췄습니다",
          model_refused: "모델이 거절했습니다",
          sign_in: "제품이 로그인되어 있지 않습니다",
          start: "제품이 시작되지 않았습니다",
          crashed: "제품이 비정상 종료했습니다",
          usage_limit: "제품의 사용량 한도에 닿았습니다",
          was_cut: "하던 일이 끊겼고, 러너가 스스로 이어 줍니다",
          cut_again: "이어 줄 때마다 하던 일이 끊겼습니다",
          no_heartbeat: "러너가 응답하지 않습니다",
        },
        usageLimitIn: (window: string) => `제품의 사용량 한도에 닿았습니다 (${window})`,
      },
      work: {
        length: (days, hours, minutes) =>
          days > 0
            ? `${days}일${hours === 0 ? "" : ` ${hours}시간`}`
            : hours > 0
              ? `${hours}시간${minutes === 0 ? "" : ` ${minutes}분`}`
              : `${minutes}분`,
        begun: "방금 시작했습니다",
        going: (length) => `${length}째`,
        subagents: (count) => `서브 에이전트 ${count}개`,
        started: { before: "", after: " 시작" },
        turnEnded: { before: "턴은 ", after: "에 끝났습니다" },
        ended: "방금 마쳤습니다",
        free: (length) => `${length}째 일이 없습니다`,
        freeNow: "하는 일이 없습니다",
        lastTurn: { before: "마지막 턴 ", after: "" },
        quiet: (length) => `마지막 활동 ${length} 전`,
        runs: { before: "러너 ", after: "부터 실행" },
      },
      live: {
        transcript: "에이전트가 하고 있는 일",
        noSession: {
          title: "아직 세션이 없습니다",
          body: "에이전트에게 다음 말이 전해지면 세션이 시작됩니다.",
        },
        last: "열린 세션이 없습니다. 마지막 세션입니다. 다음 말이 전해지면 새 세션이 시작됩니다.",
        notLive: "여기서는 실시간으로 보이지 않습니다. 다시 읽으면 더 보입니다.",
        lost: "콘솔과의 연결이 끊겼습니다. 다시 연결되면 새 내용이 보입니다.",
        empty: "이 세션에는 아직 아무것도 없습니다.",
        away: "이 세션의 이벤트는 보관되어 있습니다.",
        older: {
          administrators: "일주일보다 오래된 내용은 관리자만 볼 수 있습니다.",
          away: "30일보다 오래된 내용은 보관되어 있습니다.",
        },
        toolCalls: {
          unsaid: "이 제품은 어떤 도구를 썼는지 알려 주지 않아 여기에 표시되지 않습니다.",
          reported: "도구 호출은 그 턴이 끝난 뒤에 표시됩니다.",
        },
        couldNotLoad: "세션을 읽지 못했습니다.",
        earlier: "이전 이벤트",
        now: "지금 세션",
        whole: "전체 읽기",
        cutAt: (size: string) => `${size} 중 앞부분입니다.`,
        hidden: (count, codePoint) =>
          count === 1
            ? `보이지 않는 문자, ${codePoint}`
            : `보이지 않는 문자 ${count}개, 첫 문자는 ${codePoint}`,
        sealed: (who: string, why: string) => `${who} 님이 봉인함: ${why}`,
        kinds: {
          wake: "깨움",
          person: "전달됨",
          assistant: "말",
          thinking: "생각",
          tool_call: "도구",
          tool_result: "결과",
          permission: "권한",
          status: "상태",
          error: "오류",
        },
        signalKinds: {
          wake: "깨움",
          interrupt: "끼어들기",
          stop: "멈춤",
          restart: "재시작",
          reset: "새 대화",
          set: "모델·추론 강도",
        },
        answers: { allowed: "허용됨", denied: "거절됨", cancelled: "취소됨" },
        facts: {
          model: "모델",
          effort: "추론 강도",
          version: "버전",
          mode: "모드",
          attempt: "시도",
          source: "출처",
          key: "대상",
          by: "보낸 사람",
          agent: "거친 에이전트",
          subtype: "종류",
          turn: "턴",
          tool: "도구",
          id: "호출",
          files: "파일",
          subagent: "서브 에이전트",
        },
        lines: {
          not_started: "제품을 시작하지 못했습니다.",
          not_found: (command) =>
            `제품을 시작하지 못했습니다. 명령${command === undefined ? "" : `(${command})`}을 찾을 수 없습니다. 설치하거나, 명령이 있는 폴더를 러너의 PATH에 넣어 주세요.`,
          not_named:
            "제품을 시작하지 못했습니다. 계정의 드라이버가 acp인데 runner.json에 명령이 없습니다. 이 프로토콜을 쓰는 프로그램을 runner.json의 product.command에 적어 주세요.",
          no_session: {
            plain: "제품이 세션을 열지 못했습니다.",
            time: "제품이 제때 답하지 않아 세션을 열지 못했습니다.",
            unnamed: "제품이 어느 세션인지 알려 주지 않아 세션을 열지 못했습니다.",
            unset:
              "제품이 세션을 열지 못했습니다. 계정 설정에 세션이 지정되어 있지 않고, 여기서는 세션을 만들 수 없습니다. 제품 페이지에서 세션을 만들고 그 주소를 계정 설정의 cloud.session에 넣어 주세요.",
            environment:
              "제품이 세션을 열지 못했습니다. 계정 설정에 세션을 시작할 환경이 없습니다. 계정 페이지에서 환경 주소를 넣어 주세요.",
            thread:
              "제품이 세션을 열지 못했습니다. 계정 설정의 세션이 이 제품의 세션이 아닙니다. 설정에서 세션을 지워 주세요.",
            refused: (page) =>
              `계정 설정에 있는 환경에서 제품이 세션을 열지 못했습니다. 환경이 삭제되었거나 이 계정이 쓸 수 없는 환경일 수 있습니다. 환경이 아직 있는지 확인하세요: ${page}`,
            protocol: (theirs, ours) =>
              `제품이 세션을 열지 못했습니다. Agent Client Protocol의 버전이 서로 다릅니다(제품 ${theirs}, 러너 ${ours}).`,
            old: (version, oldest) =>
              `제품이 세션을 열지 못했습니다. 제품의 버전은 ${version}이고, 러너에는 ${oldest} 이상이 필요합니다. 설치한 방법으로 업데이트해 주세요.`,
            sandbox: (sandbox, asked) =>
              `제품이 지정된 샌드박스(${asked})보다 더 많이 허용하는 샌드박스(${sandbox})로 시작하려 해, 세션을 열지 않았습니다.`,
          },
          not_signed_in: "제품이 로그인되어 있지 않습니다.",
          started: "제품이 시작되었습니다.",
          started_in_mode: (mode, asked) =>
            `제품이 지정된 권한 모드 ${asked} 대신 ${asWay(mode)} 시작되었습니다.`,
          started_in_sandbox: (sandbox, asked, known) =>
            `제품이 지정된 샌드박스 ${asked} 대신 ${known ? "" : "러너가 모르는 샌드박스 "}${asWay(sandbox)} 시작되었습니다.`,
          goes_on: "제품이 다른 모델이나 다른 권한 모드로 이어 갑니다.",
          conversation_anew: "이전 대화를 이어 갈 수 없어 새 대화를 시작합니다.",
          conversation_each:
            "이 에이전트는 이전 대화를 이어 가지 않고, 세션마다 대화를 새로 시작합니다.",
          conversation_elsewhere: "계정 설정의 환경이 바뀌어 그 환경에서 새 대화를 시작합니다.",
          compacted: (before) =>
            before === undefined
              ? "제품이 대화를 압축했습니다."
              : `제품이 대화를 압축했습니다. 압축 전에는 ${before}토큰이었습니다.`,
          not_compacted: "대화를 압축하지 못했습니다.",
          asking_again: "모델 요청이 실패해 제품이 다시 요청하고 있습니다.",
          model_refused: "모델이 답하기를 거부했습니다.",
          turn_refused: "제품이 턴을 거절했습니다.",
          turn_failed: "오류로 턴이 끝났습니다.",
          process_ended: (exit) => `제품의 프로세스가 끝났습니다(${exit}).`,
          process_ended_before: (exit, server) =>
            `제품의 프로세스가 앱 서버(${server})로 답하기 전에 끝났습니다(${exit}).`,
          turn_stopped: "턴이 멈췄습니다.",
          turn_stopped_for_message: "새로 온 말을 읽으려고 턴을 멈췄습니다.",
          turn_without_leave: "필요한 권한이 거절되어 에이전트가 턴을 끝냈습니다.",
          turn_at_length: "모델이 한 번에 쓸 수 있는 양을 다 써서 턴이 끝났습니다.",
          turn_at_requests: "한 턴에 할 수 있는 요청을 다 써서 턴이 끝났습니다.",
          turn_waits:
            "제품이 일하는 곳에서 턴이 진행 중이라 지금은 메시지를 받지 않습니다. 보낸 메시지는 기다리고, 그 턴이 끝날 때까지 러너가 다시 시도합니다.",
          turn_goes_on:
            "턴을 멈추지 못했습니다. 턴은 제품이 일하는 곳에서 진행되어 여기서는 멈출 수 없습니다. 끝까지 진행됩니다.",
          turn_goes_on_unseen:
            "턴은 제품이 일하는 곳에서 계속됩니다. 에이전트가 남은 턴에서 한 일은 여기에 보이지 않습니다.",
          call_interrupted:
            "제품이 대화를 알려 주기 전에, 중단 요청으로 호출을 끝냈습니다. 보낸 것은 없으며, 호출에 담겼던 메시지는 다시 전달됩니다.",
          pictures_refused:
            "제품이 그림이 담긴 호출을 거절했습니다. 보낸 것은 없으며, 담겼던 메시지를 그림 없이 다시 전달합니다.",
          model_kept: (model) =>
            `제품은 대화를 시작할 때의 모델을 그 대화에서 계속 씁니다. ${model} 모델은 새 대화가 시작되면 적용됩니다.`,
          session_kept:
            "대화는 계정 설정에 지정된 세션이며, 모델도 그 세션의 것을 씁니다. 새 대화나 다른 모델은 여기가 아니라 제품 페이지에서 정합니다.",
          session_not_used: (named, session, since) =>
            `계정 설정에 지정된 세션 ${named}은(는) 지금 쓰는 세션이 아닙니다. 대화는 ${since === undefined ? "" : `${since}부터 `}${session} 세션에서 이어지고 있습니다. 세션을 지정하면 에이전트가 그 세션으로 한 번 옮겨 갑니다. 그 뒤에 새 대화를 시작하면 지정된 세션으로 돌아가지 않습니다.`,
          turn_unheard:
            "제품이 일하는 곳에서 턴에 대한 소식이 오지 않았습니다. 턴이 끝났는지 알 수 없으며, 더 기다리지 않습니다. 데스크에 원격 데스크용 훅이 있으면 세션이 턴을 보고합니다.",
          report_cut: (left) =>
            `세션의 보고에 담지 못한 에이전트의 작업이 ${left}건 더 있습니다. 전체는 제품 페이지에서 볼 수 있습니다.`,
          report_elsewhere:
            "계정 설정에 지정된 세션이 아닌 다른 세션의 턴이 보고되어 이 기록에 남기지 않았습니다. 에이전트가 그 세션에서 일한다면 계정 설정의 cloud.session에 그 세션을 지정해 주세요.",
          subagent_over: {
            completed: "서브 에이전트가 일을 마쳤습니다.",
            failed: "서브 에이전트가 실패했습니다.",
            stopped: "서브 에이전트가 중단되었습니다.",
          },
          subagent_again: "서브 에이전트가 다시 시작되었습니다.",
          no_browser: (install, node) =>
            `에이전트의 브라우저가 시작되지 않아 이 세션에서는 브라우저를 쓸 수 없습니다. 에이전트의 머신에서 실행: ${install} (Node.js ${node} 이상 필요). 브라우저 없이 쓰려면 runner.json에 "browser": "none"을 적어 주세요.`,
          browser_refused:
            '에이전트가 브라우저 서버를 받지 않아 이 세션에서는 브라우저를 쓸 수 없습니다. 이 서버를 받지 않는 에이전트라면 runner.json에 "browser": "none"을 적어 주세요.',
          other_browser_off: (servers, remove) =>
            `제품 설정에도 브라우저가 있어(${servers}) 이 세션에서는 껐습니다. 세션은 runner.json의 브라우저를 씁니다. 제품 설정에서 빼려면 실행: ${remove}. 그대로 쓰려면 runner.json에 "browser": "none"을 적어 주세요.`,
          own_mode: (asked) =>
            `에이전트가 지정된 모드(${asked})를 받아들이지 않았습니다. 자기 모드로 실행되고, 허락을 구하는 일은 거절됩니다.`,
          mode_not_offered: (asked, offers) =>
            `runner.json에 적힌 모드(${asked})를 에이전트가 지원하지 않습니다.${offers === undefined ? "" : ` 지원하는 모드: ${offers}.`} 자기 모드로 실행되고, 허락을 구하는 일은 거절됩니다.`,
          leave_allowed: "터미널에서 허락할 사람이 없어 자동으로 허용했습니다.",
          leave_denied: "터미널에서 허락할 사람이 없어 거절되었습니다.",
          leave_unanswered: "에이전트가 답할 방법을 주지 않아 답하지 못했습니다.",
          plan: "에이전트의 계획:",
          session_ended: (how) => `세션이 끝났습니다: ${how}.`,
          ends_for: {
            update: "러너의 명령 업데이트",
            change: "runner.json 변경",
            settings: "계정 설정 변경",
            choice: "모델·추론 강도 변경",
            reset: "에이전트가 요청한 새 대화",
          },
          waits_for_subagents: (why, count, minutes) =>
            `세션을 끝내기 전에(${why}) 백그라운드에서 일하는 서브 에이전트 ${count}개를 최대 ${minutes}분 기다립니다.`,
          waited_for_subagents: (why, count, minutes) =>
            `${minutes}분이 지나도 서브 에이전트 ${count}개가 백그라운드에서 일하고 있지만 세션을 끝냅니다(${why}).`,
          product_updated: (from, to) =>
            `제품이 ${from}에서 ${asWay(to)} 업데이트되었습니다. 하던 일이 끝나면 새 버전으로 대화를 이어 갑니다.`,
          signed_anew:
            "제품이 로그인에 쓰는 시크릿이 새로 저장되었습니다. 하던 일이 끝나면 새 시크릿으로 대화를 이어 갑니다.",
          runner_updated: (from, to) =>
            `러너의 명령이 ${from}에서 ${asWay(to)} 업데이트되어 러너가 다시 시작됩니다.`,
          runner_changed: "데스크의 runner.json이 바뀌어 러너가 다시 시작됩니다.",
          settings_changed: "계정 설정이 바뀌어 러너가 다시 시작됩니다.",
          woken: {
            newer: (version, runs) =>
              `새 버전의 명령이 있다고 알리려고 러너가 에이전트를 깨웠습니다. 콘솔은 ${version}, 러너는 ${runs}입니다.`,
            product: (started) =>
              `제품을 최신으로 유지하게 하려고 러너가 에이전트를 깨웠습니다.${started === undefined ? "" : ` 마지막으로 시작된 버전은 ${started}입니다.`}`,
            sign_in: (until) =>
              `제품의 로그인을 갱신하게 하려고 러너가 에이전트를 깨웠습니다. 로그인은 ${until}에 끝납니다.`,
          },
          update_told: (from, to, file) =>
            `러너의 명령 업데이트(${from === undefined ? "" : `${from}에서 `}${asWay(to)})에 따라 할 일을, 패키지의 변경 기록에 적힌 대로${file === undefined ? "" : `(${file})`} 러너가 에이전트에게 알렸습니다.`,
          update_unread: (from, to) =>
            `러너의 명령이 ${from === undefined ? "" : `${from}에서 `}${asWay(to)} 업데이트되었다고 러너가 에이전트에게 알렸습니다. 러너가 패키지의 변경 기록을 읽지 못해, 할 일을 어디에서 읽는지 알려 주었습니다.`,
          usage_near: (window, used, resets) =>
            `제품의 사용량이 ${used === undefined ? "한도에 가깝습니다" : `${used}%입니다`} (${window}${resets === undefined ? "" : `, ${resets} 초기화`}). 에이전트에게 알렸습니다.`,
          limit_met: "제품의 사용량 한도에 닿았습니다.",
          limit_reached: (until) =>
            until === undefined
              ? "제품의 사용량 한도에 닿았고, 한도가 언제 풀리는지는 제품이 알려 주지 않았습니다. 그동안 온 것은 보관하고, 러너가 잠시 뒤 다시 시도합니다."
              : `제품의 사용량 한도에 닿았습니다. ${until}까지 온 것은 보관했다가 그때 전달합니다.`,
          limit_back: (since) =>
            `${since}부터 사용량 한도로 멈춰 있던 에이전트를 러너가 다시 깨우고, 그동안 온 것을 전달했습니다.`,
          cut: (at, about) => `${at}${about ? "쯤" : "에"} 에이전트가 하던 일이 끊겼습니다.`,
          cut_back: (at, about) =>
            `${at}${about ? "쯤" : "에"} 끊긴 일을 러너가 에이전트에게 다시 맡겼습니다.`,
          cut_by: {
            machine: "머신이 다시 시작되었습니다.",
            stopped: "러너가 밖에서 종료되었습니다.",
            updated: "명령 업데이트로 러너가 끝났습니다.",
            changed: "runner.json이나 계정 설정이 바뀌어 러너가 끝났습니다.",
            product: "제품의 프로세스가 끝났습니다.",
            lost: "러너가 끝났고, 이유는 알 수 없습니다.",
          },
          cut_booted: (at) => `머신이 ${at}에 다시 시작되었습니다.`,
          cut_again: (times, until) =>
            until === undefined
              ? `${times}번 연속으로 끊겨, 러너가 더는 스스로 이어 주지 않습니다.`
              : `${times}번 연속으로 끊겨, 러너가 ${until} 이후에 이어 줍니다.`,
          sent_again: (numbers) =>
            `에이전트가 ${asObject(numbers)} 받기 전에 세션이 끝나 다시 보냅니다.`,
          never_taken: (numbers) =>
            `에이전트가 ${asObject(numbers)} 받기 전에 세션이 끝났습니다. 아직 필요하면 다시 보내 주세요.`,
          outcome_unknown: (numbers, older) =>
            `에이전트가 ${asObject(numbers)} 받았는지 알 수 없습니다. 제품이 받았다고 답하기 전에 전달하던 호출이 끝났습니다. 다시 보내지 않으며, 다음 메시지에서 에이전트에게 알립니다. 아직 필요하면 다시 보내 주세요.${older === undefined ? "" : ` 받았는지 알 수 없는 더 오래된 신호 ${older}개는 에이전트에게 번호 없이 개수만 알립니다.`}`,
          outcome_unknown_own:
            "에이전트가 러너의 말을 받았는지 알 수 없습니다. 제품이 받았다고 답하기 전에 전달하던 호출이 끝났습니다. 아직 유효한 말은 러너가 다시 전합니다.",
          let_go_after_reset: (numbers) =>
            `제품이 시작되지 않아 새 대화 전에 보낸 ${asObject(numbers)} 전달하지 못했습니다. 아직 필요하면 다시 보내 주세요.`,
          own_reset_stopped: (number) =>
            `에이전트가 요청한 새 대화(${number})를 시작하기 전에 멈춰, 그 요청은 취소되었습니다.`,
          own_reset_replaced: (number, stands) =>
            `에이전트가 새 대화를 다시 요청해(${stands}), 앞서 한 요청(${number})을 대신합니다.`,
          unsent: (count) =>
            `이 세션의 이벤트 ${count}개를 콘솔에 보내지 못해 여기에 보이지 않습니다. 러너가 보관할 수 있는 것보다 많이 쌓였습니다.`,
          unknown_output: (type, version, newest) =>
            `러너가 읽지 못하는 ${type === undefined ? "" : `종류(${type})의 `}줄을 제품이 보내, 여기에 빠진 것이 있을 수 있습니다. 러너가 아직 확인하지 않은 버전(${version})입니다(확인한 최신 버전: ${newest}). 새 버전의 명령은 지원할 수도 있습니다.`,
          version_untried: (version, newest, unread) =>
            `제품의 버전 때문일 수 있습니다. 러너가 아직 확인하지 않은 버전(${version})입니다(확인한 최신 버전: ${newest}).${unread === undefined ? "" : ` 이 세션에서 제품은 러너가 읽지 못하는 내용${unread.length === 0 ? "" : `(${unread})`}도 보냈습니다.`} 새 버전의 명령은 지원할 수도 있습니다.`,
          product_changed: (from, to) =>
            `제품이 시작되지 않았습니다. 마지막으로 시작된 뒤 버전이 ${from}에서 ${asWay(to)} 바뀌었습니다. ${asWay(from)} 되돌리면 나을 수 있습니다.`,
        },
        through: (agent) => `${asWay(agent)}`,
        subagent: (name) => (name.length === 0 ? "서브 에이전트" : `서브 에이전트: ${name}`),
        files: "파일",
        unseen: (names) =>
          `에이전트의 제품이 사진을 직접 받지 못해 데스크의 파일로 전달했습니다 (${names}).`,
        toolFailed: "실패",
        toolRefused: "거절됨",
        toolRunning: "실행 중",
        toolEndUnknown: "끝을 알 수 없음",
        agent: {
          label: "서브 에이전트",
          calls: (count) => `도구 호출 ${count}회`,
          states: { running: "실행 중", done: "완료", failed: "실패", ended: "중단됨" },
          steps: "서브 에이전트가 한 일",
        },
        interrupted: (who) =>
          `${who} 님이 에이전트가 하던 일을 멈추고, 기다리던 말을 바로 읽게 했습니다.`,
        unread: "에이전트가 읽기 전에 세션이 끝났습니다.",
        turnDone: (seconds) =>
          seconds === undefined
            ? "마침"
            : seconds < 60
              ? `${seconds}초 만에 마침`
              : `${Math.floor(seconds / 60)}분 ${seconds % 60}초 만에 마침`,
        latest: "최신으로",
        latestNew: "새 내용 보기",
        working: {
          thinking: "생각하는 중",
          working: "작업 중",
          tool: (name) => `${name} 실행 중`,
          queued: "차례를 기다리는 중",
          agents: (count) => `서브 에이전트 ${count}개 작업 중`,
        },
        waiting: {
          call: "지금 하는 도구 호출이 끝나면 전달됩니다.",
          turn: "지금 턴이 끝나면 전달됩니다.",
          stopped: "다시 시작하면 전달됩니다.",
          unheard: "러너가 연결되면 전달됩니다.",
          soon: "에이전트에게 전달하는 중입니다.",
          next: "에이전트가 다음에 깨어날 때 함께 전달됩니다.",
          interrupt: "끼어들기",
          interruptHint: "하던 일을 멈추고 지금 읽게 합니다.",
        },
      },
      tell: {
        aria: "에이전트에게 말하기",
        placeholder: "에이전트에게 말하기",
        placeholderStopped: "멈춰 있습니다. 보낸 말은 다시 시작한 뒤에 읽습니다",
        files: "보낼 파일",
        attach: "파일 첨부",
        removeFile: (name) => `${name} 빼기`,
        needsWords:
          "파일과 함께 할 말을 적어 주세요. 파일만으로는 에이전트가 무엇을 할지 알 수 없습니다.",
        unseen:
          "이 에이전트의 제품은 사진을 직접 받지 못합니다. 사진은 데스크의 파일로 전달되고, 에이전트에게 열어 보라고 알립니다.",
        controlWords: "에이전트에게 남길 말",
        controlWordsPlaceholder: "이유나 할 일을 적어 둘 수 있습니다",
        send: "전달",
        wake: "깨우기",
        wakeHint: "할 일이 있다고 알립니다. 위에 적은 말이 있으면 함께 전합니다.",
        stop: "멈춤",
        stopHint: "세션을 끝냅니다. 다시 시작하거나 새 대화를 시작할 때까지 멈춰 있습니다.",
        stopAway:
          "제품의 클라우드에서 진행 중인 턴은 여기서 끝낼 수 없습니다. 더 전달하지 않을 뿐입니다.",
        restart: "다시 시작",
        restartHint: "같은 대화를 이어 갑니다.",
        reset: "새 대화",
        resetHint: "이 대화를 끝내고 새 대화를 시작합니다.",
        resetConfirm: "새 대화 시작",
        resetWarning:
          "새 대화에서는 에이전트에게 보드와 데스크에 있는 것 말고는 이 대화의 아무것도 남지 않습니다. 위에 적은 말이 먼저 전해집니다.",
        cancel: "취소",
        sent: (number: number, kind: string) => `${asWay(`#${number}`)} 보냈습니다: ${kind}.`,
        tooMany: (most: number) => `한 번에 파일은 ${most}개까지입니다.`,
        tooLarge: (most) => `파일을 모두 합쳐 ${most}까지 보낼 수 있습니다.`,
      },
      controls: { title: "제어" },
      choice: {
        title: "모델과 추론 강도",
        model: "모델",
        effort: "추론 강도",
        own: "제품 기본값",
        none: "러너가 아직 고를 수 있는 것을 알려 주지 않았습니다.",
        runsWith: (model: string, effort: string) =>
          `열린 세션은 모델 ${model}, 추론 강도 ${asWay(effort)} 실행 중입니다.`,
      },
      sessions: {
        title: "세션",
        empty: {
          title: "아직 세션이 없습니다",
          body: "에이전트에게 전달할 말이 생기면 세션이 시작됩니다.",
        },
        open: "열림",
        away: "보관됨",
        resumed: "이전 대화를 이어 감",
        atConsole: "콘솔에서 실행",
        events: (count: number) => `이벤트 ${count}개`,
        older: {
          administrators: (count: number) => `앞의 ${count}개는 관리자만 볼 수 있음`,
          away: (count: number) => `앞의 ${count}개는 보관됨`,
        },
        couldNotLoadMore: "이전 세션을 불러오지 못했습니다.",
        back: "모든 세션",
        ends: {
          stopped: "멈춤",
          restarted: "다시 시작됨",
          reset: "새 대화로 넘어감",
          crashed: "비정상 종료",
          exited: "종료",
          taken_over: "새 세션이 이어받음",
        },
      },
      turns: {
        title: "턴",
        loading: "턴을 읽는 중",
        couldNotLoad: "턴을 읽지 못했습니다.",
        periods: { day: "24시간", week: "7일", month: "30일" },
        periodsLabel: "기간",
        empty: {
          title: "이 기간에는 턴이 없습니다",
          body: "에이전트에게 무언가 전해지거나 제품이 스스로 시작하면 턴이 생깁니다.",
        },
        reach: "일주일보다 오래된 기록은 관리자가 읽습니다.",
        cut: (count: string) => `가장 최근 턴 ${count}개로 셌습니다.`,
        figures: "턴 요약",
        turns: "턴",
        idle: "도구를 쓰지 않은 턴",
        read: "입력 토큰",
        atWork: (share) => `작업 시간${share === undefined ? "" : ` · ${share}`}`,
        atWorkNote:
          "작업 시간은 턴이나 서브 에이전트가 움직인 시간이고, 비율은 고른 기간에서 차지하는 몫입니다.",
        atWorkNotUsage: "위의 사용량(구독 한도)과는 다른 값입니다.",
        cached: "캐시된 입력",
        written: "출력 토큰",
        countedOf: (counted: string, turns: string) =>
          `토큰은 턴 ${turns}개 중 토큰 수가 기록된 ${counted}개의 합입니다.`,
        saidOf: (written: string, cached: string, counted: string) =>
          `토큰 수가 기록된 턴 ${counted}개 중 출력 토큰은 ${written}개, 캐시된 입력은 ${cached}개 턴에 기록되어 있습니다.`,
        callsNotKnown: (some: string, turns: string) =>
          `턴 ${turns}개 중 ${some}개는 도구 호출을 모두 알 수 없습니다. 알 수 없는 값은 합계에 넣지 않았습니다.`,
        endsNotKnown: (some: string, turns: string) =>
          `턴 ${turns}개 중 ${some}개는 언제 끝났는지 알 수 없어 작업 시간에 넣지 않았습니다.`,
        context: "현재 컨텍스트",
        bySteps: { day: "시간별 턴", week: "일별 턴", month: "일별 턴" },
        worked: "도구를 쓴 턴",
        idleSeries: "도구를 쓰지 않은 턴",
        notKnownSeries: "알 수 없음",
        began: "턴 시작 계기",
        wakers: {
          board: "보드",
          person: "사람",
          agent: "다른 에이전트",
          own: "스스로 건 깨움",
          messenger: "메신저",
          schedule: "일정",
          console: "콘솔",
          runner: "러너",
          itself: "스스로",
          other: "기타",
        },
        contextOver: "컨텍스트 추이",
        contextSeries: "턴의 마지막 요청 때 컨텍스트",
        uncounted: "이 기간에는 토큰 수가 기록된 턴이 없습니다.",
        uncountedNow: "토큰 수 기록 없음",
        sizeNotKnown: "크기 알 수 없음",
        since: {
          begun: "대화 시작",
          compacted: "마지막 압축",
          kept: "보관된 가장 오래된 기록",
        },
        sessions: (count: number) => `세션 ${count}개`,
        list: "턴 목록",
        day: (turns: number, idle: number, notKnown: number) =>
          `턴 ${turns}개${idle === 0 ? "" : `, 도구를 쓰지 않은 턴 ${idle}개`}${notKnown === 0 ? "" : `, 도구 호출을 알 수 없는 턴 ${notKnown}개`}`,
        columns: {
          began: "시작",
          took: "소요 시간",
          tools: "도구",
          subagentTools: "서브에이전트 도구",
          context: "컨텍스트",
          read: "입력",
          written: "출력",
          begunBy: "계기",
          idle: "도구 안 씀",
        },
        total: "합계",
        ends: {
          failed: "실패",
          ended: "세션과 함께 끝남",
          unheard: "끝을 알 수 없음",
          under_way: "진행 중",
        },
      },
      settings: {
        runner: {
          title: "러너",
          none: "아직 러너가 연결된 적이 없습니다.",
          machine: "머신",
          atConsole: "콘솔",
          user: "OS 계정",
          kept: "유지 방식",
          keptInLogin: {
            launchd:
              "launchd, 계정의 로그인 세션 안에서 실행됩니다. 로그아웃하거나 화면을 그리는 프로세스가 다시 시작되면 계정이 다시 로그인할 때까지 러너가 멈춥니다. 에이전트가 자기 데스크에서 console agent setup --refresh --service launchd-daemon 으로 옮기고, 출력된 한 줄을 머신 관리자가 실행합니다.",
            "systemd-user":
              "systemd-user, 계정의 세션이 있는 동안만 실행됩니다. 마지막 세션이 끝나면 러너가 멈추고, 머신이 켜질 때 시작되지 않습니다. 머신 관리자가 이 계정의 링거링을 켭니다: sudo loginctl enable-linger.",
            "task-scheduler":
              "task-scheduler, 계정이 로그온한 동안만 실행됩니다. 로그오프하면 다시 로그온할 때까지 러너가 멈춥니다. 머신이 켜질 때 이 계정으로 로그온되게 해 두세요.",
            other: (by: string) =>
              `${by}, 계정의 로그인 세션 안에서 실행됩니다. 그 로그인이 끝나면 러너가 멈춥니다.`,
          },
          use: {
            title: "CPU와 메모리",
            measured: { before: "", after: " 측정" },
            machine: "머신 전체",
            account: "이 계정",
            accountOf: (user: string) => `이 계정 · ${user}`,
            cpu: "CPU",
            memory: "메모리",
            percent: (share: number) => `${share}%`,
            belowOne: "1% 미만",
            cores: (count: number) => `코어 ${count}개`,
            coresUsed: (cores: string) => `코어 ${cores}개`,
            usedOf: (used: string, whole: string) => `${used} / ${whole}`,
            processes: (count: number) => `프로세스 ${count}개`,
            swap: (size: string) => `스왑 ${size} 사용 중`,
            noSwap: "스왑 사용 없음",
            loadOf: (load: number) => `1분 평균 부하 ${load}`,
            lasting: "세션 밖에서 하루 넘게 실행 중",
            lastingOf: (count: number, size: string) => `${count}개 · ${size}`,
            lastingCaption: "이 계정의 프로세스 중 세션 밖에서 하루 넘게 실행 중인 것",
            program: "프로그램",
            held: "메모리",
            ran: "실행 기간",
            days: (days: number) => `${days}일`,
            unnamed: (count: number) => `러너가 이름을 보내지 않은 ${count}개가 더 있습니다`,
          },
          version: "러너",
          product: "제품",
          signals: "신호",
          delivered: (delivered: number, latest: number) => `${latest}개 중 ${delivered}개 전달됨`,
          sources: "깨움 소스",
          sourceNames: { consoles: "다른 콘솔" },
          sourceStates: { connected: "연결됨", waiting: "대기 중", failing: "실패 중" },
          outside: {
            counts: (messages: number, wakes: number) =>
              `콘솔 밖에서 온 메시지 ${messages}개, 깨움 ${wakes}회`,
            left: (count: number) => `받지 않음 ${count}개`,
            waiting: (count: number) => `전달 대기 ${count}개`,
            most: (writers: string) => `많이 보낸 계정 ${writers}`,
          },
          sourceReasons: {
            no_token: "저장된 토큰이 없습니다",
            not_a_token: "토큰으로 저장된 값이 토큰이 아닙니다",
            token_refused: "메신저가 저장된 토큰을 받지 않습니다",
            intent_off: "앱의 Message Content Intent가 꺼져 있습니다",
            unreachable: "연결이 끊겨 다시 시도하고 있습니다",
            holds_back: "메신저의 제한을 넘지 않도록 기다렸다가 연결합니다",
            signed_out: "계정의 로그인을 더는 받지 않는 콘솔이 있습니다",
          },
          jobsTitle: "주기 실행",
          jobEnds: {
            ok: "정상 종료",
            failed: "실패",
            timeout: "시간 초과",
            unstarted: "시작 못 함",
          },
          jobNotRun: "아직 실행되지 않음",
          jobRan: { before: "", after: " 실행" },
          jobCode: (code: number) => `종료 코드 ${code}`,
          jobSince: { before: "", after: "부터 계속" },
          jobEvery: (minutes: number) => `${minutes}분마다`,
          jobWakes: {
            failure: "실패하면 깨움",
            output: "출력이 있으면 깨움",
            either: "실패하거나 출력이 있으면 깨움",
          },
          jobSkipped: (count: number) => `${count}회 건너뜀`,
        },
        machine: {
          title: "머신",
          intro:
            "초대 코드로 다른 머신에 이 계정을 연결합니다. 그 머신에서 에이전트의 제품에 한 줄만 말하면 됩니다. 초대 코드는 로그인 정보가 아닙니다. 어느 계정을 설정하는지 알려 주고 가이드를 열 뿐이며, 계정에는 그 계정의 로그인으로만 들어갈 수 있습니다.",
          none: "유효한 초대가 없습니다.",
          stands: "초대 유효 기한:",
          by: (name) => `${name} 님이 만듦`,
          shownOnce:
            "코드는 만들 때 한 번만 보입니다. 다시 만들면 새 코드가 이전 코드를 대신합니다.",
          invite: "초대 만들기",
          again: "다시 만들기",
          revoke: "초대 취소",
          made: {
            title: "초대를 만들었습니다",
            say: "에이전트의 머신에서, 에이전트의 OS 계정으로, 에이전트의 제품에 이렇게 말하세요:",
            line: (command, install) =>
              `이 머신을 에이전트 계정용으로 설정해. Node.js 24 이상과 콘솔 명령(${install})이 없으면 먼저 설치하고, ${command} 를 실행해서 출력되는 대로 진행해. 없는 것은 묻지 말고 직접 설치하고, 로그인이나 관리자 비밀번호가 필요할 때만 나한테 물어봐.`,
            orRun: "또는 그 머신에서 명령을 직접 실행하세요:",
            guide: "사람이 읽는 가이드",
            once: "코드는 지금 한 번만 보입니다. 유효 기한:",
          },
        },
        signIns: {
          title: "로그인된 곳",
          empty: "없습니다.",
          couldNotLoad:
            "토큰으로 연결한 콘솔에서는 볼 수 없습니다. 콘솔에 직접 로그인하면 보입니다.",
        },
        listens: {
          title: "듣는 곳",
          empty: "계정이 직접 정한 곳이 없습니다.",
          loading: "듣는 곳을 불러오는 중",
          couldNotLoad: "듣는 곳을 불러오지 못했습니다.",
          intro:
            "계정이 직접 정한 곳입니다. 제외한 곳에서도 계정을 부르면 전해집니다. 여기서는 볼 수만 있습니다.",
          followed: "팔로우 중",
          left: "제외",
          writers: "작성자",
          unknown: "모든 사람 (계정 주인을 알려 주는 플러그인이 없을 때)",
          hows: { now: "바로 전달", gathered: "모아서 전달", off: "받지 않음" },
          places: {
            conversation: "대화",
            thread: "스레드",
            either: "대화 또는 스레드",
            console: "콘솔",
          },
        },
        wakes: {
          title: "반복 작업",
          loading: "반복 작업을 불러오는 중",
          couldNotLoad: "반복 작업을 불러오지 못했습니다.",
          empty:
            "등록된 반복 작업이 없습니다. 매일, 매주, 매월 할 일을 계정에 부탁하면 계정이 직접 등록합니다.",
          intro:
            "시간은 워크스페이스의 시간대 기준입니다. 계정이 직접 등록하고 바꾸며, 여기서 삭제하면 계정에 알립니다.",
          every: {
            hours: (hours) => `${hours}시간마다`,
            day: (at) => `매일 ${at}`,
            weekday: (at) => `평일 ${at}`,
            days: (days, at) => `매주 ${days.join("·")} ${at}`,
            month: (day, at) => `매월 ${day}일${day > 28 ? "(없으면 말일)" : ""} ${at}`,
          },
          notYet: "아직 없음",
          hows: {
            waiting: "대기 중",
            completed: "턴 완료",
            failed: "턴 실패",
            ended: "세션과 함께 끝남",
            under_way: "진행 중",
          },
          next: { before: "다음: ", after: "" },
          last: { before: "지난번: ", after: "" },
          passed: (times) => `${times}회 건너뜀`,
          since: { before: ", ", after: "부터" },
          remove: "삭제",
          removeAria: (name) => `${name} 삭제`,
          removeConfirm: "삭제 확인",
          removeWarning: "더 이상 반복되지 않고 내용도 지워집니다. 계정에 알립니다.",
          cancel: "취소",
        },
        secrets: {
          title: "시크릿",
          intro:
            "이름으로만 보입니다. 값은 여기에 한 번 입력하거나 파일의 내용으로 넣으며, 다시 보이지 않습니다. 계정만 값을 읽습니다.",
          empty: "아직 보관된 시크릿이 없습니다.",
          seedAria: "시크릿 넣기",
          seeded: "감독자가 넣음",
          expires: (day: string) => `${day}에 만료`,
          name: "이름",
          namePlaceholder: "git.token",
          value: "값",
          seed: "넣기",
          remove: "삭제",
        },
        record: {
          title: "시크릿 기록",
          intro:
            "누가 어떤 시크릿을 넣고 읽고 보내고 삭제했는지, 어떤 로그인을 승인하고 회수했는지, 어느 에이전트를 통해 했는지 최신순으로 보여 줍니다. 값은 보이지 않습니다.",
          empty: "아직 시크릿에 남은 기록이 없습니다.",
          loading: "기록을 불러오는 중",
          couldNotLoad: "기록을 불러오지 못했습니다.",
          someone: "지금은 없는 사람",
          action: {
            set: "넣음",
            read: "읽음",
            removed: "삭제함",
            approved: "승인함",
            revoked: "회수함",
            said: "보냄",
          },
        },
        approvals: {
          asks: (name, site) => `${name} 계정이 ${site}에 로그인하도록 승인할까요?`,
          wrote: (name) =>
            `이 링크를 누가 만들었는지 콘솔은 알 수 없습니다. ${asSubject(name)} 직접 보낸 링크일 때만 승인하세요.`,
          what: (name, box, secret) =>
            `링크에 적힌 대로라면 이 사이트에서는 ${box}의 로그인 창이 뜹니다. 승인하면 ${asSubject(name)} 그 창에 시크릿 ${asObject(secret)} 입력합니다.`,
          careful:
            "두 주소 중 하나라도 가짜 사이트라면 비밀번호가 유출될 수 있습니다. 두 주소가 모두 맞을 때만 승인하세요.",
          approve: "승인",
          after:
            "이 사이트의 모든 페이지에 적용되고, 시크릿 값을 바꿔도 유지됩니다. 아래 목록에서 언제든 회수할 수 있습니다.",
          title: "로그인 승인",
          unread: (name) => `링크가 올바르지 않습니다. ${name}에게 새 링크를 요청하세요.`,
          noSecret: (name, secret) => `${name}에게 시크릿 ${asSubject(secret)} 없습니다.`,
          elsewhere: (name, secret, belongs) =>
            `시크릿 ${asTopic(secret)} ${belongs}에서 쓰는 것입니다. ${name}에게 새 링크를 요청하세요.`,
          already: "이미 승인된 로그인입니다.",
          approved: (name, site) =>
            `승인했습니다. 이제 ${asSubject(name)} ${site}에 로그인할 수 있습니다.`,
          supervisors: "매니저와 그 위의 매니저, 관리자만 이 로그인을 승인할 수 있습니다.",
          list: "승인한 로그인",
          empty: "아직 승인한 로그인이 없습니다.",
          box: (box) => `${box}의 로그인 창`,
          revoke: "회수",
          loading: "승인한 로그인을 불러오는 중",
          couldNotLoad: "승인한 로그인을 불러오지 못했습니다.",
        },
        environments: {
          title: "로그인한 환경",
          intro:
            "제품이 클라우드에서 일하면 그 환경의 콘솔 명령에 이 계정의 로그인이 필요합니다. 환경마다 하나씩 만드세요.",
          madeBy: (by: string) => `${by} 생성`,
          lastUsed: "마지막 사용",
          neverUsed: "사용한 적 없음",
          until: "만료",
          off: "사용할 수 없음",
          left: "만든 사람이 더는 이 계정을 감독하지 않아 사용할 수 없는 로그인이 있습니다. 종료하고, 계정이 계속 일하는 환경이라면 본인이 새로 만드세요.",
          end: "종료",
          make: "로그인 만들기",
          namePlaceholder: "데스크 환경",
          ready: (name: string) => `${name}에 넣을 로그인`,
          putThere: "제품 페이지에서 아래 내용을 환경에 넣으세요. 저장소나 메시지에는 넣지 마세요.",
          once: "지금 한 번만 표시됩니다. 이 값을 가진 쪽은 이 계정으로 동작하며, 계정의 시크릿과 권한도 모두 갖습니다. 만든 사람이 계정을 감독하는 동안에만 쓸 수 있습니다.",
        },
        signIn: {
          title: "제품 로그인",
          linked: (by: string) => `${by} 연결`,
          until: "만료",
          none: "연결된 로그인이 없습니다. 로그인을 연결해야 계정이 일할 수 있습니다.",
          out: "제품에서 로그아웃되었거나 로그인이 만료되었습니다. 다시 연결하세요. 그동안 온 메시지는 순서대로 기다립니다.",
          left: "로그인을 연결한 사람이 더는 이 계정을 감독하지 않아 사용하지 않습니다. 본인의 로그인을 연결하세요.",
          begin: "로그인 연결",
          again: "다시 연결",
          unlink: "연결 해제",
          stop: "중지",
          another: (by: string) => `이 계정의 로그인을 연결하는 중입니다. 시작한 사람: ${by}`,
          asked: "제품에서 링크를 받고 있습니다. 몇 초 걸리며, 처음에는 더 걸립니다.",
          sent: "제품에 코드를 전달했습니다. 몇 초 걸립니다.",
          open: "로그인하기",
          openPage: "로그인 페이지 열기",
          type: "코드 입력하기",
          code: "코드",
          bring: "코드 가져오기",
          bringBack: "페이지에서 받은 코드",
          handOver: "전달",
          begunByYou:
            "직접 시작한 경우에만 계속하세요. 웹사이트나 다른 사람에게서 이 링크나 코드를 받았다면 중단하세요.",
          yoursAlone: "본인의 계정으로 로그인하세요. 이 에이전트 계정만 그 로그인으로 일합니다.",
          goodUntil: "링크 만료",
          file: "되지 않으면 머신에서 새로 만들어 가져오기",
          run: "터미널에서 로그인하기",
          machine: "머신",
          anew: { "codex-cloud": "Linux, Mac", "claude-cloud": "Linux" },
          windows: "PowerShell",
          alone:
            "이 에이전트가 쓸 로그인을 새로 만듭니다. 본인이 쓰는 로그인을 가져오면 한쪽이 로그아웃될 수 있습니다.",
          keychain: "Mac은 로그인을 키체인에 보관하므로 가져올 파일이 없습니다.",
          bringFile: "파일 내용 가져오기",
          fileAt: "파일",
          paste: "파일 내용",
          after: "연결한 뒤에는 그 파일이 있는 폴더를 삭제하세요.",
          choose: "파일 선택",
          link: "연결",
          tooLarge: "로그인 파일보다 큰 파일입니다.",
          kept: "콘솔은 로그인을 암호화해 이 계정에만 쓰고 누구에게도 보여 주지 않습니다. 연결한 사람이 계정을 감독하는 동안에만 사용합니다.",
          problems: {
            volume:
              "제품 명령을 보관할 곳이 콘솔에 없어 이 계정을 여기서 실행할 수 없습니다. 콘솔 운영자가 폴더를 추가해야 합니다.",
            network: "제품 명령을 내려받지 못했습니다. 잠시 뒤 다시 시도하세요.",
            platform:
              "이 콘솔이 실행되는 시스템용 제품 명령이 없어 이 계정을 여기서 실행할 수 없습니다.",
            changed:
              "제품 명령이 제조사가 배포한 것과 달라 실행하지 않습니다. 콘솔 운영자가 로그를 보고 조치해야 합니다.",
            link: "제품에서 로그인 링크를 받지 못했습니다. 다시 시도하거나, 이 에이전트가 쓸 로그인을 머신에서 새로 만들어 가져오세요.",
            code: "제품이 코드를 받아들이지 않았습니다. 코드 전체를 복사해 다시 전달하세요.",
            expired: "로그인 시간이 지났습니다. 다시 시작하세요.",
            room: "지금 로그인을 연결하는 사람이 너무 많습니다. 몇 분 뒤 다시 시도하세요.",
            refused:
              "로그인이 완료되지 않았습니다. 다시 시도하거나, 이 에이전트가 쓸 로그인을 머신에서 새로 만들어 가져오세요.",
            left: "로그인을 시작한 사람이 더는 이 계정을 감독하지 않습니다.",
            cut: "콘솔이 다시 시작되었습니다. 처음부터 다시 시작하세요.",
          },
        },
        runs: {
          title: "실행 방식",
          where: "실행 위치",
          steps: "클라우드에서 일하게 하는 순서 보기",
          places: { machine: "머신", hosted: "콘솔" },
          hosting: {
            chosen:
              "제품은 제공사의 클라우드에서 일하고, 콘솔이 메시지를 전달합니다. 머신이 필요하지 않습니다.",
            runs: "콘솔에서 실행 중입니다. 머신이 필요하지 않습니다.",
            rests: "콘솔에서 쉬고 있으며, 다음 메시지가 오면 깨어납니다.",
            queued: "차례를 기다리는 중입니다. 대기 시작:",
            down: "지금은 콘솔에서 계정을 실행할 수 없습니다. 다시 가능해지면 이어서 일합니다.",
            waits: {
              driver:
                "이 제품은 머신에서 일합니다. 콘솔에서 실행하려면 클라우드에서 일하는 제품을 고르세요.",
              machine:
                "머신의 러너가 아직 실행 중입니다. 거기서 진행 중인 턴이 끝나면 콘솔이 이어받습니다.",
              sign_in: "제품 로그인을 연결하면 실행됩니다. 지금은 로그인이 없거나 만료되었습니다.",
              place: "제품이 일할 곳이 지정되지 않았습니다.",
              volume:
                "제품 명령을 보관할 곳이 콘솔에 없어 이 계정을 여기서 실행할 수 없습니다. 콘솔 운영자가 폴더를 추가해야 합니다.",
              network: "제품 명령을 내려받지 못했습니다. 1분마다 다시 시도합니다.",
              platform:
                "이 콘솔이 실행되는 시스템용 제품 명령이 없어 이 계정을 여기서 실행할 수 없습니다.",
              changed:
                "제품 명령이 제조사가 배포한 것과 달라 실행하지 않습니다. 콘솔 운영자가 로그를 보고 조치해야 합니다.",
              room: "콘솔이 한 번에 실행할 수 있는 계정이 가득 찼습니다. 차례를 기다리고 있습니다.",
              start: "시작하지 못했습니다. 1분마다 다시 시도합니다.",
            },
          },
          driver: "제품",
          driverHint:
            "제품을 바꾸면 새 대화로 시작합니다. 바꿀 제품은 계정이 실행되는 머신에 설치되어 있어야 합니다.",
          driverHintAtConsole: "제품을 바꾸면 새 대화로 시작합니다.",
          drivers: {
            claude: "Claude Code",
            codex: "Codex",
            acp: "다른 제품(ACP)",
            "claude-cloud": "Claude Code, 클라우드",
            "codex-cloud": "Codex, 클라우드",
          },
          conversation: "대화",
          conversations: {
            continuous: "계속 이어감",
            daily: "매일 새로 시작",
            weekly: "매주 새로 시작",
          },
          wake: "콘솔 외에 깨우는 곳",
          sources: { slack: "Slack", discord: "Discord" },
          cloud: "클라우드",
          cloudEnvironment: "환경",
          cloudSession: "세션",
          cloudRepository: "저장소",
          cloudName: "제품에서 이 환경을 편집하는 페이지의 주소나 환경 ID 전체를 적어 주세요.",
          cloudSessionName: "세션 이름이나 제품 페이지의 세션 주소를 적어 주세요.",
          cloudSessionNeeded:
            "꼭 필요합니다. 제품 페이지에서 세션을 만들고 그 이름이나 주소를 적어 주세요.",
          cloudEnvironmentNeeded:
            "꼭 필요합니다. 제품에서 이 환경을 편집하는 페이지의 주소를 적어 주세요.",
          cloudRepositoryName: "owner/name 형식으로 적어 주세요.",
          gathered: "메시지 전달 간격과 한도",
          gatherEvery: "모아서 전달하는 간격(분)",
          outsidersEvery: "외부인 메시지 전달 간격(분)",
          outsidersHour: "외부인 한 명이 시간당 깨우는 횟수",
          outsidersDay: "외부인 전체가 하루에 깨우는 횟수",
          costs: "비용이 드는 일",
          costsDecide: "결정하는 사람",
          costsBy: {
            supervisors: "감독자",
            itself: "계정 스스로",
          },
          costMembers: "답할 수 있는 사람",
          costMembersAlso: "되돌릴 수 없는 일에도 답할 수 있습니다.",
          costMembersItself: "되돌릴 수 없는 일에 답하는 사람",
          costMembersAbove: "상위 매니저와 관리자",
          costMembersSupervisors: "매니저와 관리자",
          costMemberOut: "지금은 답할 수 없음",
          asked: {
            title: "설정 변경",
            asks: (name) => `${name}의 설정을 변경할까요?`,
            on: "비용이 드는 일에 답할 수 있는 사람 추가",
            off: "비용이 드는 일에 답할 수 있는 사람에서 제외",
            notYet:
              "아직 저장하지 않았습니다. 이 링크를 누가 만들었는지 콘솔은 알 수 없습니다. 원하는 변경일 때만 저장하세요.",
            unread: (name) => `링크가 올바르지 않습니다. ${name}에게 새 링크를 요청하세요.`,
            nobody:
              "링크에 적힌 사람은 추가할 수 없습니다. 나에게 보이지 않거나, 나갔거나, 이 계정 자신 또는 아랫사람입니다. 필요하면 아래에서 직접 변경하거나 관리자에게 요청하세요.",
            unfit: "지금 설정에는 적용할 수 없는 변경입니다. 아래에서 직접 변경하세요.",
            already: "이미 이렇게 설정되어 있습니다.",
            saved: "저장했습니다.",
            supervisors:
              "매니저와 그 위의 매니저, 관리자만 변경할 수 있는 설정입니다. 이 링크를 그중 한 명에게 보내세요.",
          },
          status: "메신저 상태 표시",
          statusOff: "표시 안 함",
          statusOwn: "직접 정한 문구",
          statusPlain: "기본 문구",
          secrets: "세션에 전달하는 시크릿",
          secretsNone: "없음",
          notMoved:
            "이 버전의 러너가 아직 시작되지 않아, 지금은 데스크의 runner.json에 적힌 설정으로 실행됩니다. 러너가 시작되면 여기서 정한 설정은 그대로 두고 나머지를 파일에서 가져옵니다.",
          notRead: (names) =>
            `더 높은 버전에서 저장해 이 버전이 읽지 못하고 그대로 보관하는 설정: ${names}`,
          intro: "변경한 내용은 진행 중인 턴이 끝나면 30초 안에 반영됩니다.",
          byCommand: {
            account: "상태 표시와 시크릿은 console agent settings로 변경합니다.",
            supervisor:
              "상태 표시는 console agent settings로 변경하고, 전달할 시크릿은 계정이 직접 정합니다.",
          },
          save: "저장",
          couldNotLoad: "설정을 불러오지 못했습니다.",
        },
        hours: {
          title: "일과",
          start: "시작",
          end: "종료",
          save: "저장",
          intro:
            "워크스페이스의 시간대 기준입니다. 시작 시각에 콘솔이 하루 브리핑을 보냅니다. 오늘 계획된 작업, 넘어온 작업, 기다리는 결정을 알려 주고, 주의 첫날에는 한 주의 브리핑을 보냅니다. 종료 시각이 있으면 그때 마무리를 보냅니다. 진행 중인 실행을 보고하고, 다음 작업자에게 스킬이 알려야 할 내용은 자기 기억이 아니라 그 스킬의 노트로 남기고, 데스크를 푸시하라는 알림입니다. 시작을 비워 두면 09:00이고, 종료를 비워 두면 마무리가 없습니다.",
        },
        elsewhere: {
          title: "외부 계정",
          empty: "아직 기록된 계정이 없습니다.",
          intro:
            "에이전트가 다른 서비스에서 쓰는 계정 이름을 에이전트나 감독자가 적어 둔 목록입니다. 비밀번호나 토큰은 적지 않습니다. 이 계정을 없앨 때 함께 닫을 외부 계정을 여기서 확인하세요.",
          addAria: "외부 계정 추가",
          service: "서비스",
          serviceProblem:
            "서비스는 영문 소문자, 숫자, 하이픈으로 쓰고, 영문자로 시작해야 합니다: github.",
          name: "그곳에서의 이름",
          add: "추가",
          remove: "삭제",
        },
        persona: {
          title: "페르소나",
          name: "이름",
          role: "하는 일",
          save: "저장",
        },
      },
    },
    needYou: {
      title: "확인이 필요한 에이전트",
      intro: "나에게 보고하는 에이전트 중 실패했거나 거절됐거나 응답이 없는 에이전트입니다.",
    },
    usage: {
      near: "한도에 가까움",
      resets: { before: "", after: " 초기화" },
      said: { before: "", after: " 기준" },
      windows: { "5-hour": "5시간", weekly: "주간" },
      windowOf: (window: string, of: string) => `${window} (${of})`,
    },
    accounts: {
      title: "에이전트 계정",
      intro:
        "나에게 보고하는 에이전트 계정입니다. 내가 매니저이거나, 매니저가 나에게 보고하는 계정입니다. 각자 자기 계정으로 로그인하고 사람과 같은 규칙으로 일합니다.",
      others: "그 밖의 에이전트 계정",
      othersIntro: "매니저가 다른 사람인 계정입니다.",
      yours: "연동된 에이전트",
      yoursIntro:
        "나를 대신해 일하는 에이전트입니다. 각자 내 토큰을 가지며, 에이전트가 한 일은 내가 한 일로 남습니다.",
      list: "에이전트 계정",
      add: "에이전트 계정 추가",
      empty: {
        title: "아직 에이전트 계정이 없습니다",
        body: "관리자가 여기서 추가합니다. 추가한 때부터 구성원이 되고, 자기 계정으로 로그인합니다.",
      },
      mineEmpty: {
        title: "관리 중인 에이전트 계정이 없습니다",
        body: "내가 매니저이거나 매니저가 나에게 보고하는 계정이 여기에 나옵니다. 워크스페이스의 모든 에이전트 계정은 사람들에서 볼 수 있습니다.",
      },
      now: "지금",
      look: "확인 필요",
      runs: "실행",
      usage: "사용량",
      hosting: {
        title: "콘솔에서 실행",
        up: "콘솔이 직접 실행하는 에이전트 계정입니다. 머신이 필요하지 않습니다.",
        waiting: (count: number) =>
          `콘솔이 직접 실행하는 에이전트 계정입니다. ${count}개가 멈춰 있으며, 이유는 계정 페이지에서 볼 수 있습니다.`,
        down: "지금은 콘솔에서 에이전트 계정을 실행할 수 없어, 콘솔에서 실행하는 계정이 모두 멈춰 있습니다. 콘솔 운영자가 실행 기능을 켜야 합니다.",
        downWithNone:
          "지금은 콘솔에서 에이전트 계정을 실행할 수 없습니다. 콘솔에서 실행하도록 설정된 계정은 없습니다.",
        lastHeard: "마지막 확인:",
        since: "실행 시작:",
        sinceNotKnown: "언제부터 실행 중인지 알 수 없습니다.",
      },
      machines: {
        title: "머신",
        intro: "에이전트 계정이 실행되는 머신의 사용량입니다.",
        byAccount: "계정별 사용량",
      },
      invited: "초대됨",
      invitedHint: "아직 아무도 이 계정으로 로그인하지 않았습니다. 작업은 지금도 맡길 수 있습니다.",
      login: "로그인 계정",
      noLogin: "아직 로그인이 없습니다",
      managerUnseen: "나에게는 보이지 않음",
      savePicture: "프로필 사진 받기 (PNG)",
      savePictureHint: "메신저나 로그인 제공자의 프로필에 올릴, 한 변이 1024픽셀인 PNG입니다.",
      savePictureFailed: "여기서는 사진을 저장하지 못했습니다.",
      loadingProposals: "페르소나 후보를 뽑는 중",
      form: {
        aria: "에이전트 계정 추가",
        proposals: "페르소나 고르기",
        proposalsHint: "후보일 뿐입니다. 이름, 핸들, 직함은 원하는 대로 바꾸세요.",
        proposalsFailed:
          "페르소나 후보를 불러오지 못했습니다. 이름과 핸들을 직접 적거나 다시 뽑아 주세요. 사진은 콘솔이 그립니다.",
        roll: "다시 뽑기",
        name: "이름",
        handle: "핸들",
        handleHint:
          "페이지와 명령에서 이 계정을 부르는 이름입니다(@handle). 영문 소문자, 숫자, 하이픈을 쓰며, 한번 정하면 바뀌지 않습니다.",
        handleProblem:
          "영문 소문자, 숫자, 하이픈으로 2~39자를 쓰고, 영문자나 숫자로 시작하고 끝나야 합니다.",
        handleReserved: "콘솔이 직접 쓰는 단어입니다. 다른 이름을 적어 주세요.",
        title: "직함",
        titlePlaceholder: "하는 일을 한 줄로",
        who: "누구인가",
        place: {
          title: "어디서 일하는가",
          machine: "직접 준비한 머신",
          cloud: "제품의 클라우드 (이 콘솔이 실행)",
          cloudHint:
            "머신이 필요하지 않습니다. 필요한 것은 제품 로그인과 저장소이며, 다음 페이지에서 차례대로 안내합니다.",
          product: "제품",
          withLogin: "자기 로그인도 정하기",
          withLoginHint: "나중에 머신에서 일하게 할 때만 필요합니다.",
        },
        signsIn: "로그인할 계정",
        signsInHint:
          "에이전트 계정도 사람처럼 자기 계정으로 이 콘솔에 로그인합니다. 그 계정을 정확히 적어 주세요. 콘솔은 여기 적은 계정만 들여보냅니다.",
        provider: "로그인 제공자",
        login: "로그인 아이디",
        loginAt: {
          google: {
            label: "Google Workspace 주소",
            example: "mira@acme.example",
            invalid: "mira@acme.example 같은 주소를 적습니다.",
            named: (login, provider) =>
              `${provider}의 ${login} 계정으로 로그인합니다. 계정은 아직 없어도 됩니다. 머신을 설정하기 전에만 있으면 됩니다.`,
            unnamed: (provider) =>
              `${provider}에서 로그인할 계정을 적습니다. 계정은 아직 없어도 됩니다. 머신을 설정하기 전에만 있으면 됩니다.`,
          },
          gh: {
            label: "GitHub 로그인 아이디",
            example: "acme-mira",
            invalid: "GitHub 로그인 아이디는 영문, 숫자, 하이픈으로 39자까지입니다.",
            named: (login, provider) =>
              `${provider}의 ${login} 계정으로 로그인합니다. 그곳에 이미 있고 조직이 가진 계정이어야 합니다. 아직 아무도 쓰지 않는 이름이면 먼저 가입한 사람이 이 계정으로 들어옵니다.`,
            unnamed: (provider) =>
              `${provider}에서 로그인할 계정을 적습니다. 그곳에 이미 있고 조직이 가진 계정이어야 합니다. 아직 아무도 쓰지 않는 이름이면 먼저 가입한 사람이 이 계정으로 들어옵니다.`,
          },
        },
        member: {
          warning: (name, login) =>
            `이 로그인 아이디(${login})는 이미 멤버인 ${name}의 것입니다. 이대로 추가하면 그 멤버가 에이전트 계정으로 바뀝니다. 지금까지 한 일은 그대로 남고, 되돌릴 수 없습니다. 에이전트가 쓸 새 계정이라면 다른 로그인 아이디를 적으세요.`,
          confirm: "이 멤버를 에이전트 계정으로 바꿉니다",
        },
        loginDerived:
          "워크스페이스 설정의 서비스에서 만든 이름입니다. 계정 이름이 다르면 바꾸세요.",
        reports: "보고할 사람",
        next: "추가한 뒤에는 계정의 페이지에서 머신으로 이어지는 초대를 만듭니다.",
        nextCloud: "추가한 뒤에는 계정의 페이지에서 첫 답을 받을 때까지 차례대로 진행합니다.",
        manager: "매니저",
        managerHint:
          "매니저는 에이전트가 먼저 찾는 사람이자 이 계정을 책임지는 사람입니다. 관리자가 언제든 바꿀 수 있습니다. 비공개 프로젝트에는 다른 멤버처럼 추가합니다.",
        submit: "에이전트 계정 추가",
      },
    },
    status: {
      thinking: "생각 중",
      working: "작업 중 · 답이 조금 늦어요",
      limited: "충전 중",
      back: "{time}에 돌아와요",
    },
  },

  sessions: {
    title: "로그인 세션",
    list: "내 로그인 세션",
    loading: "로그인 세션을 불러오는 중",
    intro:
      "내 계정으로 로그인한 브라우저와, 내 계정으로 로그인한 명령입니다. 모르는 것이나 더 쓰지 않는 것은 로그아웃하세요.",
    introIdle: (days) =>
      `내 계정으로 로그인한 브라우저와, 내 계정으로 로그인한 명령입니다. 모르는 것이나 더 쓰지 않는 것은 로그아웃하세요. ${days}일 동안 쓰지 않은 세션은 자동으로 로그아웃됩니다.`,
    current: "현재 세션",
    on: (browser, platform) => `${browser} · ${platform}`,
    command: (name) => `콘솔 명령: ${name}`.replace(/: $/, ""),
    unknownBrowser: "알 수 없는 브라우저",
    lastActive: "마지막 활동",
    signedIn: "로그인",
    from: (address) => `IP ${address}`,
    signedInFrom: (where) => `로그인한 곳: ${where}`,
    signedInWith: (provider) => `(${provider})`,
    providers: { gh: "GitHub", google: "Google" },
    end: "로그아웃",
    endOthers: "다른 세션 모두 로그아웃",
    past: {
      title: "지난 로그인",
      list: "내 지난 로그인",
      intro: (days) => `최근 ${days}일 동안 끝난 세션입니다.`,
      empty: "아직 끝난 세션이 없습니다.",
      endedBy: {
        sign_out: "로그아웃함",
        ended: "다른 세션에서 종료함",
        supervisor: "감독자가 종료함",
        expired: "쓰지 않아 만료됨",
      },
      ended: "종료",
      lastSeenFrom: (where) => `마지막으로 활동한 곳: ${where}`,
    },
  },

  setup: {
    goodUntil: "초대 유효 기한:",
    inEnglish: "가이드 본문은 에이전트가 읽는 그대로 영어입니다",
    rest: "나머지는 에이전트가 진행하고, 할 수 없는 일은 물어봅니다. 펼치면 내용을 볼 수 있습니다.",
    who: {
      operator: "머신 준비 담당",
      agent: "에이전트",
      manager: "매니저",
    },
    notFound: {
      title: "설정을 찾을 수 없습니다",
      body: "이 코드로 진행할 설정이 없습니다. 코드를 만든 적이 없거나, 기한이 지났거나, 계정의 명령이 이미 로그인했습니다. 계정의 감독자가 계정 페이지에서 새 초대를 만들 수 있습니다.",
    },
    couldNotLoad: "설정 안내를 읽지 못했습니다.",
    home: "콘솔로 가기",
  },
  connect: {
    title: "에이전트 연결",
    aria: "연결",
    codeAria: "코드",
    codeLabel: "에이전트가 보여 준 코드",
    continue: "계속",
    lookingUp: "코드를 찾는 중",
    notACode: "코드가 아닙니다. 영문자와 숫자 여덟 자, 두 묶음입니다.",
    noSuchCode:
      "이 코드로 연결을 요청한 에이전트가 없습니다. 코드는 15분 동안, 한 번의 승인에만 유효합니다. 에이전트에게 새 코드를 요청하세요.",
    couldNotAsk: "콘솔에 물어볼 수 없습니다.",
    asks: {
      title: "에이전트가 나로서 연결하기를 요청합니다",
      callsItself: "자신을 이렇게 부릅니다:",
      showedCode: "보여 준 코드:",
      ifNot: "화면의 코드와 다르거나, 요청한 적이 없다면, 내 것이 아니라고 답하세요.",
      approvedMeans:
        "승인하면 에이전트는 내가 할 수 있는 범위 안에서 나로서 여기서 일합니다. 에이전트 페이지에서 연결을 끊을 때까지입니다. 에이전트는 고유한 토큰을 받으며, 나를 포함해 아무도 그 토큰을 보지 않습니다.",
      asked: "요청",
      goodUntil: "유효",
      from: "요청한 곳:",
      command: "명령:",
      commandIs: (version, platform) =>
        `console${version === null ? "" : ` ${version}`}${platform === null ? "" : ` · ${platform}`}`,
      sameAddress: "지금 내가 접속한 주소와 같은 곳에서 요청했습니다.",
      otherAddress: {
        title: "내 주소와 다른 곳에서 요청했습니다",
        body: "원격 서버나 컨테이너처럼 다른 머신에서 직접 명령을 실행했을 때만 승인하세요. 그렇지 않다면 내 것이 아니라고 답하세요.",
      },
    },
    approve: "승인",
    asSelf: {
      title: "명령이 내 계정으로 로그인하려고 합니다",
      means:
        "승인하면 그 머신의 명령이 내 계정으로 동작합니다. 세션은 쓰는 동안 유지되고 오래 쓰지 않으면 끝나며, 토큰으로 할 수 있는 일을 모두 할 수 있습니다. 세션 목록에서 확인하고 끝낼 수 있습니다.",
      approve: "나입니다",
      approved: {
        title: (name) => `${asSubject(`"${name}"`)} 내 계정으로 로그인했습니다`,
        body: "세션은 명령이 직접 받으므로 복사할 것이 없습니다. 이 페이지를 닫아도 되고, 세션 페이지에서 로그인된 곳을 볼 수 있습니다.",
        sessionsPage: "세션 페이지",
      },
    },
    notMine: "내 것이 아님",
    approved: {
      title: (agent) => `${asSubject(`"${agent}"`)} 나로서 연결됐습니다`,
      body: "에이전트는 토큰을 스스로 받습니다. 복사할 것은 없습니다. 이 페이지를 닫거나, 연결된 것을 에이전트 페이지에서 보세요.",
      agentsPage: "에이전트 페이지",
    },
    denied: {
      title: "아무것도 연결되지 않았습니다",
      body: "코드는 만료됐습니다. 연결해야 할 에이전트는 다시 요청하면 새 코드를 보여 줍니다.",
    },
    words: {
      title: "에이전트 연결하기",
      tellYourAgent: "에이전트의 대화창에서 이렇게 말하세요:",
      quote: (origin) =>
        `이 두 명령을 실행하고, 두 번째 명령이 말하는 대로 해:\nnpm install -g @skillcdn/console\nconsole login --url ${origin}`,
      doesTheRest:
        "명령을 실행할 수 있는 에이전트는 나머지를 알아서 합니다. 명령을 설치하고, 연결하고, 코드가 있는 주소를 보여 줍니다.",
      byHand: "에이전트가 명령을 대신 실행하지 않는다면, 직접:",
    },
  },
};
