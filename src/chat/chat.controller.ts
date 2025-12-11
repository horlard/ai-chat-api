import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Response,
  Sse,
} from '@nestjs/common';
import { ChatService } from './chat.service';
import { Observable, from, map, interval } from 'rxjs';
import { type Response as ExpressResponse } from 'express';

@Controller()
export class ChatController {
  constructor(private chatService: ChatService) {}

  @Get('chats')
  async listChats() {
    return this.chatService.listChats();
  }

  sse(): Observable<MessageEvent> {
    return interval(1000).pipe(
      map(() => ({ data: { hello: 'world' } }) as MessageEvent),
    );
  }

  @Sse('chats/stream')
  sendMessageStream(
    @Query('content') content: string,
    @Query('chatId') chatId: string,
  ): Observable<MessageEvent> {
    return from(this.chatService.sendMessage(content, chatId)).pipe(
      map((data) => ({ data }) as MessageEvent),
    );
  }

  @Post('chats')
  async sendMessage(
    @Body('content') content: string,
    @Body('chatId') chatId: string,
    @Response() res: ExpressResponse,
  ) {
    // Set headers for streaming response
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Transfer-Encoding', 'chunked');

    const responseStream = this.chatService.sendMessage(content, chatId);

    try {
      for await (const chunk of responseStream) {
        // Write each chunk as it arrives
        res.write(JSON.stringify(chunk) + '\n');
      }

      // End the response when streaming is complete
      res.end();
    } catch (error) {
      res.status(500).json({ error: 'Streaming failed' });
    }
  }

  @Get('chats/:id')
  async getChat(@Param('id') chatId: string) {
    return this.chatService.getChat(chatId);
  }
}
