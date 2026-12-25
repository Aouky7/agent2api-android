import { baseLabel } from '../core/servers'
import { store, useStore } from '../core/store'
import { BottomSheet, ListGroup, ListItem, SectionHeader } from '../ui/components'
import { LocalGatewaySection } from './LocalGatewaySection'

/** 本机网关详情：服务启停、局域网、端口、自动启动、日志，以及服务器切换入口。 */
export function GatewaySheet({ onClose }: { onClose: () => void }) {
  const { server, servers } = useStore()
  const currentServer = server?.base
    ? `${server.name || baseLabel(server.base)} · ${server.base}`
    : `已保存 ${servers.length} 台服务器`

  return (
    <BottomSheet open title='本机网关' onClose={onClose}>
      <LocalGatewaySection showHeader={false} />
      <SectionHeader title='网关服务器' />
      <ListGroup>
        <ListItem
          icon='globe'
          iconTone='blue'
          title='切换或添加服务器'
          subtitle={currentServer}
          chevron
          onClick={() => store.openSheet({ kind: 'servers' })}
        />
      </ListGroup>
    </BottomSheet>
  )
}
