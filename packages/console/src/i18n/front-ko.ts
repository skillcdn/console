import type { FrontWords } from "./front-en.js";
import { asObject, asSubject, asWay } from "./particles.js";

// The words of the front door's own pages (ADR-0367), in Korean.

export const frontKo: FrontWords = {
  title: "콘솔",
  nothingHere: {
    title: "이 주소에는 아무것도 없습니다",
    body: "링크가 잘못되었을 수 있습니다. 워크스페이스마다 주소가 따로 있습니다.",
  },
  couldNotReach: "페이지를 읽지 못했습니다. 다시 시도하세요.",

  root: {
    title: "워크스페이스",
    lead: "워크스페이스마다 주소가 따로 있습니다. 로그인하면 내 워크스페이스가 나옵니다. 주소를 알면 바로 열어도 됩니다.",
    mine: "내 워크스페이스",
    operate: "워크스페이스 관리",
  },

  away: {
    nowhere: {
      title: "이 주소에는 워크스페이스가 없습니다",
      body: "주소가 잘못되었거나, 워크스페이스가 아직 준비되지 않았거나 삭제되었을 수 있습니다. 주소를 알려 준 사람에게 물어보세요.",
    },
    shortly: {
      title: "지금은 이 워크스페이스를 열 수 없습니다",
      body: "열 수 있게 되면 이 페이지에서 저절로 열립니다. 몇 분이 지나도 열리지 않으면 워크스페이스 관리자에게 알려 주세요.",
    },
    closed: {
      title: "닫힌 워크스페이스입니다",
      body: "지금은 아무도 열 수 없습니다. 다시 열어야 하거나 안에서 꺼낼 것이 있으면 콘솔 운영자에게 요청하세요.",
    },
  },

  mine: {
    title: "내 워크스페이스",
    signIn: "로그인하면 내가 구성원인 워크스페이스가 나옵니다.",
    as: (login) => `${asWay(login)} 로그인했습니다.`,
    none: {
      title: "아직 워크스페이스가 없습니다",
      body: "다른 사람이 나를 추가한 워크스페이스는 그 주소에서 한 번 로그인하면 여기에 나옵니다.",
    },
    suspended: "정지됨",
    closed: "닫힘",
    another: "다른 계정으로 로그인",
  },

  invited: {
    title: "워크스페이스 만들기",
    signIn: "워크스페이스를 만들 수 있는 초대를 받았습니다. 로그인하면 관리자가 됩니다.",
    lead: (login) => `${login} 계정이 관리자가 됩니다.`,
    noCode: {
      title: "링크가 끝까지 복사되지 않았습니다",
      body: "초대에 있는 링크를 처음부터 끝까지 복사해 다시 여세요.",
    },
    unknown: {
      title: "쓸 수 없는 초대입니다",
      body: (login) =>
        `기간이 끝났거나, 이미 썼거나, ${login} 말고 다른 계정에 보낸 초대입니다. 초대한 사람에게 새 링크를 요청하세요.`,
    },
    name: "이름",
    nameHint: "구성원이 모든 페이지에서 보는 이름입니다. 나중에 바꿀 수 있습니다.",
    label: "주소",
    labelHint: "영문 소문자, 숫자, 하이픈으로 적습니다. 나중에 바꿀 수 없습니다.",
    labelMakes: (host) => `워크스페이스 주소는 ${host}입니다. 나중에 바꿀 수 없습니다.`,
    labelWrong: "영문 소문자, 숫자, 하이픈만 쓰고, 글자나 숫자로 시작하고 끝나야 합니다.",
    submit: "워크스페이스 만들기",
    steps: {
      role: "준비 시작",
      database: "저장 공간 준비",
      schema: "기본 내용 만들기",
      administrator: "관리자로 등록",
      separation: "마지막 확인",
    },
    stopped:
      "지금까지 만든 것은 그대로 있습니다. 이어서 만드세요. 다시 멈추면 초대한 사람에게 알려 주세요.",
    ready: {
      title: (name) => `${name} 준비가 끝났습니다`,
      body: "워크스페이스에 로그인한 뒤, 사람들 페이지에서 다른 사람을 추가하세요.",
      open: "워크스페이스 열기",
    },
  },

  signIn: {
    title: "운영자",
    lead: "로그인하면 이 콘솔의 워크스페이스를 관리할 수 있습니다.",
    with: (provider) => `${asWay(provider)} 로그인`,
    going: (provider) => `${asWay(provider)} 가는 중…`,
    none: "로그인할 방법이 아직 설정되지 않았습니다.",
    failure: {
      denied: "로그인을 취소했거나 허용하지 않았습니다. 다시 시도하세요.",
      expired: "로그인에 너무 오래 걸렸거나 다른 브라우저에서 끝났습니다. 다시 시도하세요.",
      failed: "로그인이 끝나지 않았습니다. 잠시 뒤 다시 시도하세요.",
      full: "워크스페이스 인원이 다 차서 새로 들어올 수 없습니다.",
      refused: "이 계정은 이 콘솔의 운영자가 아닙니다.",
      suspended: "정지된 워크스페이스라 새로 들어올 수 없습니다.",
    },
  },

  tabs: { workspaces: "워크스페이스", invitations: "초대", record: "기록" },

  state: {
    making: "만드는 중",
    active: "사용 중",
    suspended: "정지됨",
    closed: "닫힘",
    deleting: "삭제하는 중",
  },

  list: {
    title: "워크스페이스",
    make: "새 워크스페이스",
    search: "워크스페이스 찾기",
    searchHint: "이름, 짧은 이름, 주소로 찾습니다",
    none: {
      title: "아직 워크스페이스가 없습니다",
      body: "첫 워크스페이스를 만들고 관리자를 지정하세요.",
    },
    noneFound: "그런 이름의 워크스페이스가 없습니다.",
    stopped: "도중에 멈춤",
    behind: "이전 버전",
    notServed: "열리지 않음",
    near: "한도에 가까움",
    full: "한도에 닿음",
    ended: "따로 준 한도가 끝남",
    troubles: (n) => `문제 ${n}건`,
    lastActive: "마지막 사용",
    neverActive: "아직 사용 안 함",
    closed: "닫은 때",
    deletable: "완전히 삭제할 수 있음",
  },

  one: {
    open: "열기",
    back: "모든 워크스페이스",
    facts: {
      title: "기본 정보",
      address: "주소",
      slug: "짧은 이름",
      made: "만든 때",
      lastActive: "마지막 사용",
      never: "아직 없음",
      closed: "닫은 때",
      schema: "데이터베이스",
      current: "최신입니다",
      behind: (version) => `이전 버전입니다: ${version}`,
      noVersion: "아직 버전이 없습니다",
    },
    served: {
      served: "",
      keys: "열리지 않습니다. 이 워크스페이스의 키는 이 콘솔의 것이 아닌 시크릿으로 잠겨 있습니다.",
      unreachable: "열리지 않습니다. 데이터베이스에 연결할 수 없습니다.",
      separation: "열리지 않습니다. 데이터베이스가 다른 워크스페이스와 분리되어 있지 않습니다.",
      schema: "열리지 않습니다. 데이터베이스가 이 콘솔보다 새 버전입니다.",
    },

    making: {
      title: "만드는 중",
      body: "이 페이지를 닫아도 계속 진행됩니다.",
      stopped: "여기서 멈췄습니다",
      stoppedBody: "지금까지 만든 것은 그대로 있습니다. 원인을 고친 뒤 이어서 만드세요.",
      stoppedInvited:
        "초대받은 사람이 만들던 워크스페이스입니다. 원인을 고치면 그 사람이 받은 링크에서 이어서 만들 수 있습니다. 그 사람을 대신할 때만 여기서 이어서 만드세요. 이때 관리자를 새로 지정합니다.",
      goOn: "이어서 만들기",
      steps: {
        role: "데이터베이스 서버의 전용 계정",
        database: "전용 데이터베이스",
        schema: "데이터베이스 채우기",
        administrator: "첫 관리자 지정",
        separation: "다른 워크스페이스와 분리되었는지 확인",
      },
    },

    takingIn: {
      title: "콘솔을 가져오는 중",
      body: "따로 쓰던 콘솔 하나를 이 워크스페이스로 가져오고 있습니다. 서버에서 아래 명령으로 진행하며, 다 옮겨지면 열립니다.",
    },

    usage: {
      title: "사용량",
      unread: "사용량을 읽지 못했습니다.",
      readAt: "읽은 때",
      full: "가득 찬 항목은 더 추가할 수 없습니다. 아래 ‘한도’에서 늘릴 수 있습니다.",
    },

    limits: {
      title: "한도",
      set: "한도 묶음",
      setHint: "묶음은 이 콘솔의 서버 설정에서 정합니다.",
      setDefault: "default",
      unknownSet: (set) => `${set}, 서버 설정에 더는 없는 묶음`,
      own: "따로 준 한도",
      ownHint: "적은 항목은 묶음의 한도 대신 적용됩니다.",
      bounds: {
        projects: "프로젝트",
        people: "사람",
        agentAccounts: "에이전트 계정",
        storedBytes: "파일(GB)",
        plugins: "켜 둔 플러그인",
      },
      ofSet: (value) => `묶음의 한도: ${value}`,
      noneOfSet: "묶음에는 한도가 없습니다",
      until: "끝나는 날",
      untilHint: "따로 준 한도가 적용되는 마지막 날입니다(UTC). 비워 두면 끝나지 않습니다.",
      ended: "따로 준 한도가 끝나 묶음의 한도가 다시 적용됩니다.",
      endedWere: (said) => `끝난 한도: ${said}`,
      others: (said) => `따로 준 한도 가운데 서버에서만 바꾸는 것: ${said}`,
      unread: (names) => `따로 준 한도 가운데 이 버전이 몰라서 그대로 두는 것: ${names}`,
      numberWrong: "0 이상의 수를 적으세요.",
      untilNeedsBound: "따로 줄 한도를 먼저 적으세요.",
      changed: "입력하는 사이에 다른 사람이 한도를 바꿨습니다. 입력한 내용은 저장되지 않았습니다.",
      showNow: "지금 한도 보기",
      save: "한도 저장",
      saved: "저장했습니다.",
    },

    runners: {
      title: "에이전트 계정의 러너",
      none: "러너가 있는 에이전트 계정이 아직 없습니다.",
      version: "버전",
      accounts: "에이전트 계정",
      heard: "최근 응답",
      other: "그 밖의 버전",
    },

    troubles: {
      title: "문제",
      lead: (days) => `종류별로 셉니다. 지금 상태와 최근 ${days}일의 실행입니다.`,
      none: "없습니다.",
      kind: "종류",
      count: "건수",
      kinds: {
        runs_failed: "실패한 실행",
        runs_abandoned: "중단된 실행",
        agents_model_refused: "모델이 거절한 에이전트 계정",
        agents_sign_in: "제품에서 로그아웃된 에이전트 계정",
        agents_start: "제품이 시작되지 않는 에이전트 계정",
        agents_crashed: "제품이 멈춘 에이전트 계정",
        agents_usage_limit: "사용량 한도에 닿은 에이전트 계정",
        agents_cut_again: "거듭 끊기는 에이전트 계정",
        agents_no_heartbeat: "응답이 없는 에이전트 계정",
        plugin_jobs: "실패한 플러그인 작업",
      },
    },

    administrator: {
      title: "관리자 지정",
      body: "들어갈 수 있는 관리자가 없을 때 씁니다. 지정된 사람은 다음에 로그인하면 관리자가 됩니다.",
      login: "깃 호스트의 로그인 아이디 또는 Google 이메일 주소",
      submit: "지정하기",
      done: (login) => `${asSubject(login)} 다음에 로그인하면 관리자가 됩니다.`,
    },

    name: {
      title: "이름 바꾸기",
      body: "이 워크스페이스의 모든 페이지에 보이는 이름입니다.",
      name: "새 이름",
      submit: "이름 바꾸기",
      done: "이름을 바꿨습니다.",
    },

    host: {
      title: "주소 바꾸기",
      body: "새 주소가 이 콘솔로 연결되도록 DNS를 먼저 설정하세요. 이전 주소는 더 이상 열리지 않고, 모두 새 주소에서 다시 로그인합니다. 에이전트 계정도 새 주소로 다시 설정해야 합니다.",
      host: "새 주소",
      submit: "주소 바꾸기",
      done: "주소를 바꿨습니다.",
    },

    standing: {
      suspend: {
        title: "정지하기",
        body: "구성원은 읽을 수만 있고 아무것도 바꿀 수 없습니다. 에이전트도 멈춥니다.",
        submit: "워크스페이스 정지",
        ask: (name) => `${asObject(name)} 정지할까요?`,
      },
      resume: {
        title: "정지된 워크스페이스입니다",
        body: "구성원은 읽을 수만 있고 아무것도 바꿀 수 없습니다. 에이전트도 멈춰 있습니다.",
        submit: "다시 열기",
        ask: (name) =>
          `${asObject(name)} 다시 열까요?\n\n구성원이 다시 바꿀 수 있고, 에이전트도 다시 일합니다.`,
      },
      close: {
        title: "닫기",
        body: "아무도 열 수 없고 에이전트도 멈춥니다. 안에 있는 것은 모두 그대로 남고, 언제든 원래대로 다시 열 수 있습니다.",
        confirm: (slug) => `계속하려면 ${asObject(slug)} 입력하세요`,
        submit: "워크스페이스 닫기",
      },
      closed: {
        title: "닫힌 워크스페이스입니다",
        body: "아무도 열 수 없고 안에서 아무것도 실행되지 않습니다. 안에 있는 것은 모두 그대로 있습니다.",
        submit: "다시 열기",
        ask: (name) =>
          `${asObject(name)} 다시 열까요?\n\n구성원이 예전처럼 들어오고, 에이전트도 다시 일합니다.`,
      },
    },

    deletion: {
      title: "완전히 삭제하기",
      from: (when) =>
        `${when}부터 서버에서 아래 명령으로 삭제할 수 있습니다. 삭제하면 안에 있는 모든 것이 파일까지 사라지고 되돌릴 수 없습니다. 저절로 삭제되지는 않습니다.`,
      now: "이제 서버에서 아래 명령으로 삭제할 수 있습니다. 삭제하면 안에 있는 모든 것이 파일까지 사라지고 되돌릴 수 없습니다. 저절로 삭제되지는 않습니다.",
      unmade: "지금까지 만들어진 것은 서버에서 아래 명령으로 지울 수 있습니다.",
      going: "삭제하는 중",
      goingBody: "이제 아무도 열 수 없습니다. 이 페이지를 닫아도 서버에서 계속 진행됩니다.",
      stopped: "삭제하다가 여기서 멈췄습니다",
      stoppedBody: "멈춘 원인을 먼저 고친 뒤 서버에서 아래 명령을 실행하면 남은 것도 지워집니다.",
      done: (slug) => `${asObject(slug)} 삭제했습니다.`,
    },

    record: { title: "그동안 한 일", all: "전체 기록" },
  },

  make: {
    title: "새 워크스페이스",
    name: "이름",
    nameHint: "구성원이 모든 페이지에서 보는 이름입니다.",
    slug: "짧은 이름",
    slugHint: "영문 소문자, 숫자, 하이픈으로 적습니다. 나중에 바꿀 수 없습니다.",
    slugWrong: "영문 소문자, 숫자, 하이픈만 쓰고, 글자나 숫자로 시작하고 끝나야 합니다.",
    host: "주소",
    hostHint: (host) => `비워 두면 ${asObject(host)} 씁니다.`,
    hostHintUnnamed: "비워 두면 짧은 이름으로 만듭니다.",
    hostHintAlone:
      "team.example.com처럼 포트 없이 주소 하나를 적습니다. 이 콘솔로 연결되는 주소여야 합니다.",
    administrator: "첫 관리자",
    administratorHint:
      "깃 호스트의 로그인 아이디 또는 Google 이메일 주소입니다. 이 사람이 로그인해 다른 사람을 추가합니다.",
    submit: "워크스페이스 만들기",
    seeIt: "워크스페이스 보기",
  },

  invite: {
    title: "초대",
    lead: "링크를 연 사람은 워크스페이스 하나를 만들고 그 첫 관리자가 됩니다.",
    impossible: {
      title: "아직 초대할 수 없습니다",
      body: "먼저 WORKSPACE_HOST_PATTERN을 설정하세요. 초대로 만든 워크스페이스의 주소는 이 값으로 정해집니다.",
    },
    new: "새 초대",
    holds: {
      title: "워크스페이스의 한도",
      nothing: "한도가 없습니다. 사람, 에이전트 계정, 프로젝트, 파일을 얼마든지 늘릴 수 있습니다.",
      noLimit: "한도 없음",
    },
    login: "받는 사람 계정(선택)",
    loginHint:
      "깃 호스트의 로그인 아이디 또는 Google 이메일 주소입니다. 비워 두면 링크를 받은 누구나 쓸 수 있습니다.",
    note: "메모(선택)",
    noteHint:
      "어느 팀이나 채널에 보내는 링크인지 적어 두면 나중에 구별하기 쉽습니다. 다른 운영자도 볼 수 있고, 그 밖의 사람은 볼 수 없습니다.",
    days: "링크 유효 기간(일)",
    daysWrong: (atMost) => `1부터 ${atMost}까지의 정수를 적으세요.`,
    submit: "링크 만들기",
    nextOne: "하나 더 만들려면 먼저 내용을 입력하세요.",
    made: {
      title: "링크를 만들었습니다",
      body: "지금 복사하세요. 다시 보여 주지 않습니다.",
    },
    list: "만든 초대",
    none: "아직 없습니다.",
    anyone: "링크를 받은 누구나",
    only: (login) => `${login} 계정만`,
    noWorkspace: "워크스페이스 없음",
    madeAt: "만든 때",
    until: "만료",
    refused: {
      at: "쓰지 못한 때",
      why: {
        no_room: "데이터베이스 서버에 워크스페이스를 하나 더 만들 연결이 남아 있지 않습니다.",
        server: "서버가 만들기를 거절했습니다. 이유는 이 콘솔의 로그에 있습니다.",
      },
    },
    takeBack: "초대 취소",
    takeBackOf: (which, madeAt) => `초대 취소: ${which}, 만든 때 ${madeAt}`,
    takeBackAsk: (which, madeAt) =>
      `이 초대를 취소할까요?\n\n${which}, 만든 때 ${madeAt}\n\n링크가 더 이상 열리지 않습니다. 되돌릴 수 없습니다.`,
    takenBack: (which, madeAt) => `초대를 취소했습니다: ${which}, 만든 때 ${madeAt}`,
    standing: {
      open: "사용 전",
      begun: "만드는 중",
      used: "사용함",
      over: "만료됨",
      revoked: "취소됨",
    },
  },

  record: {
    title: "기록",
    lead: "운영자가 이 페이지와 서버에서 한 일, 초대로 만들어진 워크스페이스, 관리자가 바꾼 워크스페이스 이름입니다. 기록은 지워지거나 바뀌지 않습니다.",
    of: (name) => `${name}의 기록만 보여 줍니다.`,
    none: "아직 기록이 없습니다.",
    onServer: "서버에서",
    byInvitation: "초대로",
    byAdministrator: "워크스페이스 관리자",
    more: "이전 기록 더 보기",
    outcome: { refused: "거절됨", failed: "실패함" },
    details: {
      before: "이전",
      after: "이후",
      until: "끝나는 때",
      bounds: "따로 준 한도",
      host: "주소",
      step: "단계",
      said: "이유",
      login: "대상",
      set: "한도 묶음",
      resumed: "만들다 만 것에 이어서",
      unlisted: "앞서 지정했다가 뺀 관리자",
      read: "보기만 함",
      given_up: "가져오다가 그만둠",
    },
    acts: {
      "operator grant": "운영자 지정",
      "operator revoke": "운영자 권한 해제",
      "operator sign-in": "로그인",
      "operator list": "운영자 목록 확인",
      "invitation new": "초대 만들기",
      "invitation revoke": "초대 취소",
      "workspace new": "워크스페이스 만들기",
      "workspace list": "워크스페이스 목록 확인",
      "workspace check": "워크스페이스 점검",
      "workspace limits": "한도 변경",
      "workspace name": "이름 변경",
      "workspace host": "주소 변경",
      "workspace suspend": "정지",
      "workspace close": "닫기",
      "workspace resume": "다시 열기",
      "workspace delete": "삭제",
      "workspace export": "내보내기",
      "workspace adopt": "기존 콘솔 가져오기",
      "workspace rotate": "시크릿 교체",
      "workspace rotate forget": "이전 시크릿 삭제",
      "workspace reseal": "키 다시 잠그기",
      "admin grant": "관리자 지정",
      "admin revoke": "관리자 권한 해제",
      "admin list": "관리자 목록 확인",
    },
  },
};
