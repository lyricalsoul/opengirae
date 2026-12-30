import { DBOS } from "@girae/common/dbos"

export class StandInWorkflow {
  @DBOS.workflow()
  static async park(topic: string, timeoutSeconds: number = 30): Promise<void> {
    await DBOS.recv(topic, timeoutSeconds)
  }

  // for what only a cron calls. it can't be an argument, because DBOS stores those
  static body: () => Promise<void> = async () => {}

  @DBOS.workflow()
  static async run(): Promise<void> {
    await StandInWorkflow.body()
  }
}
